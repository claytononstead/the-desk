const base = "http://127.0.0.1:8080";

async function hit(path) {
  try {
    const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(25000) });
    const text = await response.text();
    console.log(new Date().toISOString(), path, response.status, text.slice(0, 240));
  } catch (err) {
    console.log(new Date().toISOString(), path, err instanceof Error ? err.message : "down");
  }
}

setTimeout(() => void hit("/api/jobs/settle"), 3000);
setTimeout(() => void hit("/api/jobs/scan"), 8000);
setTimeout(() => void hit("/api/jobs/health"), 20000);
setInterval(() => void hit("/api/jobs/settle"), 60_000);
setInterval(() => void hit("/api/jobs/scan"), 60_000);
setInterval(() => void hit("/api/jobs/health"), 60_000);
setTimeout(() => void hit("/api/jobs/refresh"), 25000);
setInterval(() => void hit("/api/jobs/refresh"), 6 * 60 * 60 * 1000);
