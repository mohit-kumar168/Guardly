import axios from "axios/dist/browser/axios.cjs";

type Envelope<T> = { success: boolean; data: T; message?: string };
type ErrorBody = {
	message?: string;
	code?: string;
	errors?: unknown[];
	requestId?: string;
};
const config = {
	baseURL: "/api/v1",
	withCredentials: true,
	headers: { "X-Guardly-Client": "web" },
	timeout: 25000,
};
export const api = axios.create(config);
const sessionClient = axios.create(config);
let refreshing: Promise<void> | undefined;

async function refreshSession() {
	async function rotate() {
		// Another tab may have refreshed while this request was waiting for the browser lock.
		try {
			await sessionClient.get("/me");
			return;
		} catch (error) {
			if (!axios.isAxiosError(error) || error.response?.status !== 401)
				throw error;
		}
		await sessionClient.post("/auth/refresh", {});
	}
	if (navigator.locks)
		await navigator.locks.request("guardly-session-refresh", rotate);
	else await rotate();
}

api.interceptors.response.use(undefined, async (error: unknown) => {
	if (
		!axios.isAxiosError(error) ||
		error.response?.status !== 401 ||
		!error.config
	)
		throw error;
	const request = error.config as typeof error.config & {
		guardlyRetried?: boolean;
	};
	if (request.guardlyRetried) {
		window.dispatchEvent(new Event("guardly-session-ended"));
		throw error;
	}
	request.guardlyRetried = true;
	refreshing ??= refreshSession().finally(() => {
		refreshing = undefined;
	});
	try {
		await refreshing;
	} catch (refreshError) {
		if (
			axios.isAxiosError(refreshError) &&
			refreshError.response?.status === 401
		) {
			window.dispatchEvent(new Event("guardly-session-ended"));
		}
		throw refreshError;
	}
	return api.request(request);
});

export async function get<T>(path: string, signal?: AbortSignal) {
	try {
		return (await api.get<Envelope<T>>(path, { signal })).data.data;
	} catch (error) {
		if (
			!axios.isAxiosError(error) ||
			![502, 503, 504].includes(error.response?.status ?? 0) ||
			signal?.aborted
		)
			throw error;
		// Safe reads can recover after a dropped connection. Writes may already have committed.
		await new Promise((resolve) => setTimeout(resolve, 250));
		return (await api.get<Envelope<T>>(path, { signal })).data.data;
	}
}

export async function send<T = void>(
	method: "post" | "put" | "patch" | "delete",
	path: string,
	data?: unknown,
	headers?: Record<string, string>,
) {
	return (await api.request<Envelope<T>>({ method, url: path, data, headers }))
		.data?.data;
}

export async function publicPost(path: string, data: unknown) {
	await sessionClient.post(path, data);
}

export function errorMessage(error: unknown) {
	if (axios.isAxiosError<ErrorBody>(error)) {
		if (error.response?.data?.code === "POLICY_VERSION_CONFLICT")
			return "This policy changed elsewhere. Reload the published policy before editing again.";
		const body = error.response?.data;
		const status = error.response?.status;
		const method = error.config?.method;
		const reference = body?.requestId ? ` Reference ${body.requestId}.` : "";
		if (!status || status >= 500) {
			const unavailable = !status || [502, 503, 504].includes(status);
			if (method && method !== "get" && method !== "head") {
				return `Guardly couldn't confirm that this change was saved. Refresh the affected view before trying again.${reference}`;
			}
			return (
				(unavailable
					? "Guardly is temporarily unavailable. Try loading this again."
					: "Guardly couldn't load this data. Try again, and use the reference if it keeps happening.") +
				reference
			);
		}

		const details = body?.errors
			?.filter((entry): entry is string => typeof entry === "string")
			.join(" ");
		return [
			body?.message ||
				(error.response
					? `Request failed (${error.response.status}).`
					: "Unable to reach Guardly."),
			details,
		]
			.filter(Boolean)
			.join(" ");
	}
	return error instanceof Error ? error.message : "Something went wrong.";
}

export function query(values: Record<string, string | number | undefined>) {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(values)) {
		if (value !== undefined && value !== "") params.set(key, String(value));
	}
	return params.size ? `?${params}` : "";
}
