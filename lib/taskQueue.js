/**
 * FIFO Image Generation Queue (v1.6)
 * - Configurable concurrency (1~4)
 * - Automatic exponential-backoff retry (0~2 retries) on transient network/429/5xx errors
 * - Per-task timeout protection (default 90s)
 * - Global AbortController cancellation
 */

export class TaskQueue {
    constructor({ maxConcurrency = 1, maxRetries = 1, timeoutMs = 90000, onStatusChange = null } = {}) {
        this.maxConcurrency = Math.min(4, Math.max(1, Number(maxConcurrency) || 1));
        this.maxRetries = Math.min(2, Math.max(0, Number(maxRetries) || 0));
        this.timeoutMs = Math.max(15000, Number(timeoutMs) || 90000);
        this.onStatusChange = onStatusChange;
        this.running = 0;
        this.queue = [];
        this.activeControllers = new Set();
    }

    setConfig({ maxConcurrency, maxRetries } = {}) {
        if (maxConcurrency !== undefined) {
            this.maxConcurrency = Math.min(4, Math.max(1, Number(maxConcurrency) || 1));
        }
        if (maxRetries !== undefined) {
            this.maxRetries = Math.min(2, Math.max(0, Number(maxRetries) || 0));
        }
        this._pump();
    }

    setConcurrency(n) {
        this.setConfig({ maxConcurrency: n });
    }

    getStatus() {
        return { running: this.running, pending: this.queue.length, total: this.running + this.queue.length };
    }

    _emit() {
        if (typeof this.onStatusChange === 'function') this.onStatusChange(this.getStatus());
    }

    enqueue(label, taskFn) {
        return new Promise((resolve, reject) => {
            const controller = new AbortController();
            this.queue.push({ label, taskFn, controller, resolve, reject });
            this._emit();
            this._pump();
        });
    }

    cancelAll() {
        while (this.queue.length > 0) {
            const item = this.queue.shift();
            item.controller.abort();
            item.reject(new Error('任务已从队列中取消'));
        }
        this.activeControllers.forEach(c => c.abort());
        this.activeControllers.clear();
        this._emit();
    }

    _isRetryable(err, signal) {
        if (signal?.aborted) return false;
        const msg = String(err?.message || '');
        if (/401|403|400|取消|AbortError/i.test(msg)) return false;
        return true;
    }

    async _runWithRetry(item) {
        let lastErr = null;
        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
            if (item.controller.signal.aborted) throw new Error('任务已取消');
            const timeoutCtrl = new AbortController();
            const onOuterAbort = () => timeoutCtrl.abort();
            item.controller.signal.addEventListener('abort', onOuterAbort, { once: true });
            const timer = setTimeout(() => timeoutCtrl.abort(), this.timeoutMs);

            try {
                return await item.taskFn(timeoutCtrl.signal);
            } catch (err) {
                lastErr = timeoutCtrl.signal.aborted && !item.controller.signal.aborted
                    ? new Error(`单次生图超过 ${Math.round(this.timeoutMs / 1000)} 秒已自动超时中止`)
                    : err;
                if (attempt < this.maxRetries && this._isRetryable(lastErr, item.controller.signal)) {
                    const backoff = 1500 * Math.pow(2, attempt);
                    await new Promise(r => setTimeout(r, backoff));
                    continue;
                }
                throw lastErr;
            } finally {
                clearTimeout(timer);
                item.controller.signal.removeEventListener('abort', onOuterAbort);
            }
        }
        throw lastErr;
    }

    _pump() {
        while (this.running < this.maxConcurrency && this.queue.length > 0) {
            const item = this.queue.shift();
            if (item.controller.signal.aborted) continue;

            this.running++;
            this.activeControllers.add(item.controller);
            this._emit();

            this._runWithRetry(item)
                .then(res => item.resolve(res))
                .catch(err => item.reject(err))
                .finally(() => {
                    this.running = Math.max(0, this.running - 1);
                    this.activeControllers.delete(item.controller);
                    this._emit();
                    this._pump();
                });
        }
    }
}
