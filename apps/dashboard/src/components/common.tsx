import {
	useEffect,
	useRef,
	useState,
	type FormEvent,
	type ReactNode,
} from "react";
import { errorMessage, get, query } from "@/api/client";
import type { Page } from "@/api/types";

export function useResource<T>(url: string | null) {
	const [revision, setRevision] = useState(0);
	const [result, setResult] = useState<{
		url: string;
		revision: number;
		data?: T;
		error?: string;
	}>();
	useEffect(() => {
		if (!url) return;
		const controller = new AbortController();
		get<T>(url, controller.signal).then(
			(data) => {
				if (!controller.signal.aborted) setResult({ url, revision, data });
			},
			(error) => {
				if (!controller.signal.aborted)
					setResult({ url, revision, error: errorMessage(error) });
			},
		);
		return () => controller.abort();
	}, [url, revision]);
	const current = result?.url === url ? result : undefined;
	return {
		data: current?.data,
		error: current?.revision === revision ? current.error : undefined,
		loading: Boolean(url && current?.revision !== revision),
		reload: () => setRevision((value) => value + 1),
	};
}

export function useAction() {
	const inFlight = useRef(new Set<string>());
	const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
	const [feedback, setFeedback] = useState<{
		error?: string;
		message?: string;
	}>({});

	async function run(key: string, task: () => Promise<unknown>, success = "") {
		if (inFlight.current.has(key)) return;
		inFlight.current.add(key);
		setPending(new Set(inFlight.current));
		setFeedback({});
		try {
			await task();
			if (success) setFeedback({ message: success });
		} catch (cause) {
			setFeedback({ error: errorMessage(cause) });
		} finally {
			inFlight.current.delete(key);
			setPending(new Set(inFlight.current));
		}
	}

	return { run, isPending: (key: string) => pending.has(key), ...feedback };
}

export function Feedback({
	error,
	message,
	loading,
	reload,
}: {
	error?: string;
	message?: string;
	loading?: boolean;
	reload?: () => void;
}) {
	return (
		<>
			{error && (
				<div className="space-y-2 rounded-md bg-red-50 p-3 text-sm text-red-900">
					<p role="alert">{error}</p>
					{reload && (
						<button className="button" type="button" onClick={reload}>
							Try again
						</button>
					)}
				</div>
			)}
			{message && (
				<p
					role="status"
					className="rounded-md bg-teal-50 p-3 text-sm text-teal-900"
				>
					{message}
				</p>
			)}
			{loading && (
				<p role="status" className="muted">
					Loading…
				</p>
			)}
		</>
	);
}

export function Heading({
	title,
	children,
}: {
	title: string;
	children?: ReactNode;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 pb-1">
			<h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
			{children}
		</div>
	);
}

export function Panel({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<section className="panel space-y-4">
			<h2 className="text-lg font-semibold">{title}</h2>
			{children}
		</section>
	);
}

export function Form({
	children,
	onSubmit,
	pending,
	label = "Save",
}: {
	children: ReactNode;
	onSubmit: (data: FormData, form: HTMLFormElement) => void;
	pending?: boolean;
	label?: string;
}) {
	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!pending)
			onSubmit(new FormData(event.currentTarget), event.currentTarget);
	}
	return (
		<form className="space-y-3" onSubmit={submit}>
			<fieldset className="space-y-3">
				{children}
				<button className="button primary" type="submit" disabled={pending}>
					{pending ? "Working…" : label}
				</button>
			</fieldset>
		</form>
	);
}

export function value(data: FormData, name: string) {
	return String(data.get(name) ?? "").trim();
}
export function dateTime(date?: string | null) {
	return date ? new Date(date).toLocaleString() : "—";
}
export function duration(seconds: number) {
	return seconds < 60
		? `${seconds}s`
		: `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
}
export function confirmName(item: string) {
	return (
		window.prompt(`Type “${item}” to confirm permanent deletion.`) === item
	);
}

export function Table({
	headers,
	children,
}: {
	headers: string[];
	children: ReactNode;
}) {
	return (
		<div className="overflow-x-auto">
			<table className="w-full">
				<thead>
					<tr>
						{headers.map((header) => (
							<th key={header}>{header}</th>
						))}
					</tr>
				</thead>
				<tbody>{children}</tbody>
			</table>
		</div>
	);
}

export function Pager({
	cursor,
	next,
	change,
}: {
	cursor?: string;
	next?: string | null;
	change: (cursor?: string) => void;
}) {
	return (
		<div className="flex gap-2">
			{cursor && (
				<button
					type="button"
					className="button"
					onClick={() => change(undefined)}
				>
					First page
				</button>
			)}
			{next && (
				<button type="button" className="button" onClick={() => change(next)}>
					Next page
				</button>
			)}
		</div>
	);
}

export async function allPages<T>(path: string) {
	const items: T[] = [];
	const separator = path.includes("?") ? "&" : "?";
	let cursor: string | null = null;
	do {
		const page: Page<T> = await get(
			`${path}${separator}${query({ limit: 100, cursor: cursor ?? undefined }).slice(1)}`,
		);
		items.push(...page.data);
		cursor = page.page.nextCursor;
	} while (cursor);
	return items;
}
