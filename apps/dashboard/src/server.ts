import dashboard from "./index.html";

const upstream = new URL(
	process.env.GUARDLY_API_URL ?? "http://127.0.0.1:8001",
);
if (!["http:", "https:"].includes(upstream.protocol))
	throw new Error("GUARDLY_API_URL must be HTTP or HTTPS");

// The browser uses a same-origin API path, so its HttpOnly cookies work without cross-site storage.
const server = Bun.serve({
	port: Number(process.env.DASHBOARD_PORT ?? 3000),
	development: process.env.NODE_ENV !== "production",
	maxRequestBodySize: 512 * 1024,
	routes: {
		"/api/v1/*": async (request) => {
			const url = new URL(request.url);
			const headers = new Headers(request.headers);
			for (const header of [
				"host",
				"connection",
				"transfer-encoding",
				"content-length",
				"accept-encoding",
				"forwarded",
				"x-forwarded-for",
				"x-forwarded-host",
				"x-forwarded-proto",
			])
				headers.delete(header);
			headers.set("accept-encoding", "identity");
			try {
				// Forward the original Origin so the API can enforce its configured browser allowlist.
				return await fetch(
					new URL(url.pathname + url.search, upstream.origin),
					{
						method: request.method,
						headers,
						body: request.body,
						redirect: "manual",
						signal: AbortSignal.timeout(20000),
					},
				);
			} catch {
				return Response.json(
					{
						success: false,
						message:
							"Guardly API is unavailable. Check that the backend is running.",
					},
					{ status: 502 },
				);
			}
		},
		"/*": dashboard,
	},
});
console.log(`Guardly dashboard listening on port ${server.port}`);
