import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { errorMessage, get, publicPost, query, send } from "@/api/client";
import type { Notice, Page, Session } from "@/api/types";
import {
	dateTime,
	Feedback,
	Form,
	Heading,
	Pager,
	Panel,
	Table,
	useAction,
	useResource,
	value,
} from "@/components/common";
import { useSession } from "@/stores/session";

function useUnreadCount(revision: number) {
	const [result, setResult] = useState<{
		count?: number;
		error?: string;
		revision?: number;
	}>({});
	useEffect(() => {
		const controller = new AbortController();
		async function countUnread() {
			let count = 0;
			let cursor: string | null = null;
			try {
				do {
					const page: Page<Notice> = await get(
						`/notifications${query({ unreadOnly: "true", limit: 100, cursor: cursor ?? undefined })}`,
						controller.signal,
					);
					count += page.data.length;
					cursor = page.page.nextCursor;
				} while (cursor && !controller.signal.aborted);
				if (!controller.signal.aborted) setResult({ count, revision });
			} catch (error) {
				if (!controller.signal.aborted)
					setResult({ error: errorMessage(error), revision });
			}
		}
		void countUnread();
		return () => controller.abort();
	}, [revision]);
	return result.revision === revision ? result : {};
}

export function NotificationsPage() {
	const [unread, setUnread] = useState(false);
	const [cursor, setCursor] = useState<string>();
	const [revision, setRevision] = useState(0);
	const action = useAction();
	const count = useUnreadCount(revision);
	const list = useResource<Page<Notice>>(
		`/notifications${query({ unreadOnly: unread ? "true" : undefined, cursor, limit: 25 })}`,
	);
	function reload() {
		list.reload();
		setRevision((current) => current + 1);
	}
	return (
		<>
			<Heading title="Notifications">
				<button className="button" type="button" onClick={reload}>
					Refresh
				</button>
			</Heading>
			<Feedback {...action} />
			<Feedback error={count.error} />
			<Panel
				title={
					count.count === undefined ? "Inbox" : `Inbox · ${count.count} unread`
				}
			>
				<label className="flex-row items-center">
					<input
						type="checkbox"
						checked={unread}
						onChange={(event) => {
							setUnread(event.target.checked);
							setCursor(undefined);
						}}
					/>
					Unread only
				</label>
				<Feedback {...list} />
				{list.data &&
					(list.data.data.length ? (
						<ul className="divide-y divide-slate-200">
							{list.data.data.map((notice) => (
								<li
									key={notice.id}
									className="flex flex-wrap items-start justify-between gap-3 py-4"
								>
									<div>
										<p className="font-medium">{notice.title}</p>
										<p className="muted">{notice.body}</p>
										<p className="text-xs text-slate-500">
											{dateTime(notice.createdAt)}
										</p>
									</div>
									{notice.readAt ? (
										<span className="muted">Read</span>
									) : (
										<button
											type="button"
											className="button"
											disabled={action.isPending(`read-${notice.id}`)}
											onClick={() =>
												action.run(
													`read-${notice.id}`,
													async () => {
														await send(
															"post",
															`/notifications/${notice.id}/read`,
														);
														reload();
													},
													"Notification marked as read.",
												)
											}
										>
											Mark as read
										</button>
									)}
								</li>
							))}
						</ul>
					) : (
						<p className="muted">
							{unread ? "No unread notifications." : "No notifications yet."}
						</p>
					))}
				<Pager
					cursor={cursor}
					next={list.data?.page.nextCursor}
					change={setCursor}
				/>
			</Panel>
		</>
	);
}

export function SettingsPage() {
	const { profile, load, clear } = useSession();
	const sessions = useResource<Session[]>("/auth/sessions");
	const action = useAction();
	const navigate = useNavigate();
	if (!profile) return null;
	function signedOut() {
		clear();
		navigate("/login", { replace: true });
	}
	return (
		<>
			<Heading title="Account settings" />
			<Feedback {...action} />
			<div className="grid gap-5 xl:grid-cols-2">
				<Panel title="Profile">
					<p className="muted">
						{profile.email} ·{" "}
						{profile.emailVerifiedAt ? "Email verified" : "Email unverified"}
					</p>
					<Form
						key={profile.name}
						pending={action.isPending("profile")}
						label="Update profile"
						onSubmit={(data) =>
							action.run(
								"profile",
								async () => {
									await send("patch", "/me", { name: value(data, "name") });
									await load();
								},
								"Profile updated.",
							)
						}
					>
						<label>
							Display name
							<input
								name="name"
								required
								minLength={2}
								maxLength={100}
								defaultValue={profile.name}
							/>
						</label>
					</Form>
					{!profile.emailVerifiedAt && (
						<>
							<button
								type="button"
								className="button"
								disabled={action.isPending("resend")}
								onClick={() =>
									action.run(
										"resend",
										() => send("post", "/auth/email/resend"),
										"Verification requested. If EMAIL_LOG_PREVIEW is enabled, check the API logs for the token; otherwise, email delivery requires a configured provider.",
									)
								}
							>
								Request verification email
							</button>
							<Form
								pending={action.isPending("verify")}
								label="Verify email"
								onSubmit={(data) =>
									action.run(
										"verify",
										async () => {
											await publicPost("/auth/email/verify", {
												token: value(data, "token"),
											});
											await load();
										},
										"Email verified.",
									)
								}
							>
								<label>
									Verification token
									<input name="token" required minLength={16} />
								</label>
							</Form>
						</>
					)}
				</Panel>
				<Panel title="Password">
					<Form
						pending={action.isPending("password")}
						label="Change password and sign out"
						onSubmit={(data) =>
							action.run("password", async () => {
								await send("post", "/auth/change-password", {
									currentPassword: data.get("current"),
									newPassword: data.get("new"),
								});
								signedOut();
							})
						}
					>
						<label>
							Current password
							<input
								required
								type="password"
								name="current"
								autoComplete="current-password"
							/>
						</label>
						<label>
							New password
							<input
								required
								type="password"
								name="new"
								minLength={10}
								autoComplete="new-password"
							/>
						</label>
					</Form>
				</Panel>
			</div>
			<Panel title="Active sessions">
				<Feedback {...sessions} />
				{sessions.data &&
					(sessions.data.length ? (
						<Table
							headers={[
								"Session",
								"Created",
								"Last used",
								"Expires",
								"Actions",
							]}
						>
							{sessions.data.map((session) => (
								<tr key={session.id}>
									<td>
										<code>{session.id.slice(0, 8)}</code>
									</td>
									<td>{dateTime(session.createdAt)}</td>
									<td>{dateTime(session.lastUsedAt)}</td>
									<td>{dateTime(session.expiresAt)}</td>
									<td>
										<button
											className="button danger"
											type="button"
											disabled={action.isPending(`revoke-${session.id}`)}
											onClick={() => {
												if (window.confirm("Revoke this session?"))
													void action.run(
														`revoke-${session.id}`,
														async () => {
															await send(
																"delete",
																`/auth/sessions/${session.id}`,
															);
															await load();
															sessions.reload();
														},
														"Session revoked.",
													);
											}}
										>
											Revoke session
										</button>
									</td>
								</tr>
							))}
						</Table>
					) : (
						<p className="muted">No active sessions returned.</p>
					))}
				<button
					type="button"
					className="button danger"
					disabled={action.isPending("logout-all")}
					onClick={() => {
						if (window.confirm("Sign out from all devices?"))
							void action.run("logout-all", async () => {
								await send("post", "/auth/logout-all");
								signedOut();
							});
					}}
				>
					Sign out everywhere
				</button>
			</Panel>
			<Panel title="Delete account">
				<p className="muted">
					Transfer or delete families you own before deleting your account.
				</p>
				<Form
					pending={action.isPending("delete-account")}
					label="Delete my account"
					onSubmit={(data) => {
						if (window.confirm("Permanently delete this parent account?"))
							void action.run("delete-account", async () => {
								await send("delete", "/me", { password: data.get("password") });
								signedOut();
							});
					}}
				>
					<label>
						Confirm your password
						<input
							name="password"
							type="password"
							autoComplete="current-password"
							required
						/>
					</label>
				</Form>
			</Panel>
		</>
	);
}
