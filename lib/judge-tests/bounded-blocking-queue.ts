import type { TestHarness } from "./index";
import { mergeJavaSources } from "./index";

// Hidden tests for the bounded-blocking-queue problem. The candidate implements
// BoundedBlockingQueue (constructor takes capacity; blocking put/take; size()).
// Contract is fixed by the starter skeleton — the harness instantiates it directly.
//
// Robustness rules learned the hard way (verified against broken submissions):
// - catch Exception, never InterruptedException: javac rejects catching a checked
//   exception the candidate's signature doesn't throw.
// - Stress consumers terminate via sentinel values, not by counting: a consumer
//   blocked in take() after the last real item would otherwise hang the run.
// - Every report line flushes immediately so a later deadlock/timeout can't
//   swallow results that already happened.
// - All harness threads are daemons and the harness exits explicitly, so a
//   candidate deadlock can't wedge the process past its own failed test.
//
// KNOWN LIMIT: the Python harness discriminates far less than the Java one.
// Under the GIL, unsynchronized deque ops are effectively atomic and
// sleep-polling passes the behavioral blocking tests (verified: a lock-free
// busy-poll impl passes 6/6 in Python but fails 3/5 in Java). The interviewer
// probes the wait/notify discipline verbally; the evaluator is told to weigh
// Python judge results accordingly (see the problem's referenceNotes).

const JAVA_HARNESS = `
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

class JudgeMain {
    static final ThreadFactory DAEMON = r -> { Thread t = new Thread(r); t.setDaemon(true); return t; };

    static void report(String name, boolean pass, String msg) {
        System.out.println("TEST " + name + (pass ? " PASS" : " FAIL " + msg));
        System.out.flush();
    }

    public static void main(String[] args) throws Exception {
        fifoOrder();
        takeBlocksWhenEmpty();
        putBlocksWhenFull();
        stressNoLossNoDup();
        stressCapacityBound();
        System.exit(0); // don't let stuck candidate threads wedge the JVM
    }

    static void fifoOrder() {
        try {
            BoundedBlockingQueue<Integer> q = new BoundedBlockingQueue<>(10);
            for (int i = 1; i <= 5; i++) q.put(i);
            StringBuilder got = new StringBuilder();
            for (int i = 0; i < 5; i++) got.append(q.take());
            boolean pass = got.toString().equals("12345") && q.size() == 0;
            report("fifo_order", pass, "expected 12345 with empty queue after, got " + got + " size=" + q.size());
        } catch (Exception e) {
            report("fifo_order", false, "threw " + e);
        }
    }

    static void takeBlocksWhenEmpty() throws Exception {
        BoundedBlockingQueue<Integer> q = new BoundedBlockingQueue<>(2);
        CountDownLatch done = new CountDownLatch(1);
        AtomicInteger taken = new AtomicInteger(-1);
        Thread consumer = DAEMON.newThread(() -> {
            try { taken.set(q.take()); done.countDown(); } catch (Exception ignored) {}
        });
        consumer.start();
        boolean early = done.await(300, TimeUnit.MILLISECONDS);
        if (early) { report("take_blocks_when_empty", false, "take() returned on an empty queue"); return; }
        q.put(42);
        boolean unblocked = done.await(2, TimeUnit.SECONDS);
        consumer.interrupt();
        report("take_blocks_when_empty", unblocked && taken.get() == 42,
            "consumer " + (unblocked ? "took " + taken.get() : "never unblocked after put"));
    }

    static void putBlocksWhenFull() throws Exception {
        BoundedBlockingQueue<Integer> q = new BoundedBlockingQueue<>(2);
        q.put(1); q.put(2);
        CountDownLatch done = new CountDownLatch(1);
        Thread producer = DAEMON.newThread(() -> {
            try { q.put(3); done.countDown(); } catch (Exception ignored) {}
        });
        producer.start();
        boolean early = done.await(300, TimeUnit.MILLISECONDS);
        if (early) { report("put_blocks_when_full", false, "put() returned on a full queue"); return; }
        int freed = q.take();
        boolean unblocked = done.await(2, TimeUnit.SECONDS);
        producer.interrupt();
        report("put_blocks_when_full", unblocked && freed == 1,
            unblocked ? "ok" : "producer never unblocked after take");
    }

    static void stressNoLossNoDup() throws Exception {
        final int producers = 4, consumers = 4, perProducer = 5000;
        final int total = producers * perProducer;
        final int SENTINEL = Integer.MIN_VALUE;
        BoundedBlockingQueue<Integer> q = new BoundedBlockingQueue<>(16);
        AtomicIntegerArray seen = new AtomicIntegerArray(total);
        ExecutorService pool = Executors.newFixedThreadPool(producers + consumers + 1, DAEMON);
        CountDownLatch producersDone = new CountDownLatch(producers);
        CountDownLatch consumersDone = new CountDownLatch(consumers);
        for (int p = 0; p < producers; p++) {
            final int base = p * perProducer;
            pool.submit(() -> {
                try { for (int i = 0; i < perProducer; i++) q.put(base + i); }
                catch (Exception ignored) {}
                producersDone.countDown();
            });
        }
        for (int c = 0; c < consumers; c++) pool.submit(() -> {
            try {
                while (true) {
                    Integer v = q.take();
                    if (v == null || v == SENTINEL) break;
                    seen.incrementAndGet(v);
                }
            } catch (Exception ignored) {}
            consumersDone.countDown();
        });
        // Once producers finish, poison the queue so idle consumers exit cleanly.
        pool.submit(() -> {
            try {
                producersDone.await(10, TimeUnit.SECONDS);
                for (int i = 0; i < consumers; i++) q.put(SENTINEL);
            } catch (Exception ignored) {}
        });
        boolean finished = consumersDone.await(15, TimeUnit.SECONDS);
        pool.shutdownNow();
        if (!finished) {
            int got = 0;
            for (int i = 0; i < total; i++) if (seen.get(i) > 0) got++;
            report("stress_no_loss_no_dup", false, "deadlock/livelock: only " + got + "/" + total + " distinct items consumed in 15s");
            return;
        }
        int dups = 0, lost = 0;
        for (int i = 0; i < total; i++) { int n = seen.get(i); if (n > 1) dups++; if (n == 0) lost++; }
        report("stress_no_loss_no_dup", dups == 0 && lost == 0, "lost=" + lost + " duplicated=" + dups + " of " + total);
    }

    static void stressCapacityBound() throws Exception {
        final int capacity = 8;
        BoundedBlockingQueue<Integer> q = new BoundedBlockingQueue<>(capacity);
        AtomicInteger maxSeen = new AtomicInteger();
        AtomicBoolean stop = new AtomicBoolean(false);
        ExecutorService pool = Executors.newFixedThreadPool(5, DAEMON);
        for (int p = 0; p < 2; p++) pool.submit(() -> {
            try { int i = 0; while (!stop.get()) q.put(i++); } catch (Exception ignored) {}
        });
        for (int c = 0; c < 2; c++) pool.submit(() -> {
            try { while (!stop.get()) q.take(); } catch (Exception ignored) {}
        });
        pool.submit(() -> {
            while (!stop.get()) maxSeen.accumulateAndGet(q.size(), Math::max);
        });
        Thread.sleep(1500);
        stop.set(true);
        pool.shutdownNow();
        pool.awaitTermination(2, TimeUnit.SECONDS);
        report("stress_capacity_bound", maxSeen.get() <= capacity,
            "size() observed at " + maxSeen.get() + " with capacity " + capacity);
    }
}
`;

const PYTHON_HARNESS = `

# ---------------- hidden tests ----------------
import threading as _t
import time as _time

_SENTINEL = object()


def _report(name, ok, msg=""):
    print(f"TEST {name} " + ("PASS" if ok else f"FAIL {msg}"), flush=True)


def _fifo_order():
    try:
        q = BoundedBlockingQueue(10)
        for i in range(1, 6):
            q.put(i)
        got = [q.take() for _ in range(5)]
        _report("fifo_order", got == [1, 2, 3, 4, 5] and q.size() == 0,
                f"expected [1..5] with empty queue after, got {got} size={q.size()}")
    except Exception as e:
        _report("fifo_order", False, f"threw {e!r}")


def _take_blocks_when_empty():
    q = BoundedBlockingQueue(2)
    result, done = [], _t.Event()

    def consumer():
        try:
            result.append(q.take())
            done.set()
        except Exception:
            pass

    _t.Thread(target=consumer, daemon=True).start()
    if done.wait(0.3):
        _report("take_blocks_when_empty", False, "take() returned on an empty queue")
        return
    q.put(42)
    ok = done.wait(2.0)
    _report("take_blocks_when_empty", ok and result == [42],
            f"consumer {'took ' + str(result) if ok else 'never unblocked after put'}")


def _put_blocks_when_full():
    q = BoundedBlockingQueue(2)
    q.put(1); q.put(2)
    done = _t.Event()

    def producer():
        try:
            q.put(3)
            done.set()
        except Exception:
            pass

    _t.Thread(target=producer, daemon=True).start()
    if done.wait(0.3):
        _report("put_blocks_when_full", False, "put() returned on a full queue")
        return
    freed = q.take()
    ok = done.wait(2.0)
    _report("put_blocks_when_full", ok and freed == 1,
            "ok" if ok else "producer never unblocked after take")


def _stress_no_loss_no_dup():
    producers, consumers, per_producer = 4, 4, 2000
    total = producers * per_producer
    q = BoundedBlockingQueue(16)
    seen = [0] * total
    seen_lock = _t.Lock()
    producers_done = [0]

    def produce(base):
        try:
            for i in range(per_producer):
                q.put(base + i)
        finally:
            with seen_lock:
                producers_done[0] += 1

    def consume():
        while True:
            v = q.take()
            if v is _SENTINEL:
                return
            with seen_lock:
                seen[v] += 1

    def poison_when_done():
        deadline = _time.time() + 10
        while _time.time() < deadline:
            with seen_lock:
                if producers_done[0] == producers:
                    break
            _time.sleep(0.01)
        for _ in range(consumers):
            q.put(_SENTINEL)

    producer_threads = [_t.Thread(target=produce, args=(p * per_producer,), daemon=True) for p in range(producers)]
    consumer_threads = [_t.Thread(target=consume, daemon=True) for _ in range(consumers)]
    poison = _t.Thread(target=poison_when_done, daemon=True)
    for th in producer_threads + consumer_threads:
        th.start()
    poison.start()
    deadline = _time.time() + 15
    for th in consumer_threads:
        th.join(max(0.0, deadline - _time.time()))
    if any(th.is_alive() for th in consumer_threads):
        got = sum(1 for n in seen if n > 0)
        _report("stress_no_loss_no_dup", False,
                f"deadlock/livelock: only {got}/{total} distinct items consumed in 15s")
        return
    lost = sum(1 for n in seen if n == 0)
    dups = sum(1 for n in seen if n > 1)
    _report("stress_no_loss_no_dup", lost == 0 and dups == 0, f"lost={lost} duplicated={dups} of {total}")


def _stress_capacity_bound():
    # Narrow capacity + many producers widens the check-then-act race window
    # enough to catch unsynchronized implementations despite the GIL.
    capacity = 2
    q = BoundedBlockingQueue(capacity)
    stop = _t.Event()
    max_seen = [0]

    def produce():
        i = 0
        while not stop.is_set():
            q.put(i); i += 1

    def consume():
        while not stop.is_set():
            q.take()

    def sample():
        while not stop.is_set():
            max_seen[0] = max(max_seen[0], q.size())

    threads = [_t.Thread(target=produce, daemon=True) for _ in range(8)]
    threads += [_t.Thread(target=consume, daemon=True) for _ in range(2)]
    threads += [_t.Thread(target=sample, daemon=True)]
    for th in threads:
        th.start()
    _time.sleep(2.0)
    stop.set()
    _report("stress_capacity_bound", max_seen[0] <= capacity,
            f"size() observed at {max_seen[0]} with capacity {capacity}")


def _no_busy_wait():
    # A consumer blocked on an empty queue must not burn CPU. Pure spin loops
    # (while not buf: pass) show ~1s of process CPU during a 1s block.
    q = BoundedBlockingQueue(2)

    def consumer():
        try:
            q.take()
        except Exception:
            pass

    cpu0 = _time.process_time()
    _t.Thread(target=consumer, daemon=True).start()
    _time.sleep(1.0)
    cpu_used = _time.process_time() - cpu0
    q.put(1)
    _report("no_busy_wait", cpu_used < 0.5,
            f"blocked take() consumed {cpu_used:.2f}s CPU in 1s — busy-waiting")


_fifo_order()
_take_blocks_when_empty()
_put_blocks_when_full()
_stress_no_loss_no_dup()
_stress_capacity_bound()
_no_busy_wait()
# Daemon threads (possibly blocked in a candidate deadlock) die with the process.
import os as _os
_os._exit(0)
`;

export const boundedBlockingQueueHarness: TestHarness[] = [
  {
    problemId: "bounded-blocking-queue",
    language: "java",
    timeoutMs: 40_000,
    buildFiles: (candidateCode) => [
      { name: "JudgeMain.java", content: mergeJavaSources(candidateCode, JAVA_HARNESS) },
    ],
  },
  {
    problemId: "bounded-blocking-queue",
    language: "python",
    timeoutMs: 40_000,
    buildFiles: (candidateCode) => [
      { name: "main.py", content: candidateCode + "\n" + PYTHON_HARNESS },
    ],
  },
];
