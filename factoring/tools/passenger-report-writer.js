import { openSync, writeFileSync, closeSync, renameSync } from "node:fs";

// Synchronous bounded writes are deliberate: the simulation itself is synchronous,
// so asynchronous writes could accumulate an unbounded queue until it yields.
export function createReportWriter(filename, { bufferBytes = 256 * 1024 } = {}) {
    const temporary = filename + ".partial";
    const fd = openSync(temporary, "w");
    let buffer = [], bytes = 0, count = 0, closed = false;
    function flush() {
        if (closed) throw new Error("Report writer is closed.");
        if (!buffer.length) return;
        writeFileSync(fd, buffer.join(""), "utf8");
        buffer = []; bytes = 0;
    }
    writeFileSync(fd, "[\n");
    return {
        write(row) {
            if (closed) throw new Error("Report writer is closed.");
            const json = JSON.stringify(row);
            if (json === undefined) throw new Error("Report row is not JSON serializable.");
            const text = (count ? ",\n" : "") + json;
            buffer.push(text); bytes += Buffer.byteLength(text); count++;
            if (bytes >= bufferBytes) flush();
        },
        flush,
        finish() {
            flush(); writeFileSync(fd, "\n]\n"); closeSync(fd); closed = true;
            renameSync(temporary, filename);
        },
        abort() {
            if (!closed) { closeSync(fd); closed = true; }
            // Keep the partial file for inspection; never replace the completed report.
            buffer = []; bytes = 0;
        }
    };
}
export function writeReportArray(filename, rows) {
    const writer = createReportWriter(filename);
    try { for (const row of rows) writer.write(row); writer.finish(); }
    finally { writer.abort(); }
}
