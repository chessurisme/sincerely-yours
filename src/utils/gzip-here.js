/** Gzips a Blob on the thread that asks. */
export const gzipHere = async (blob) => new Blob([await new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()], { type: "application/gzip" });
