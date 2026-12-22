import { useState } from "react";
import { Link } from "react-router";
import { FiActivity, FiBell, FiMonitor, FiUsers } from "react-icons/fi";
import { query } from "@/api/client";
import type { Activity, Notice, Overview, Page } from "@/api/types";
import {
	dateTime,
	duration,
	Feedback,
	Heading,
	Panel,
	Table,
	useResource,
} from "@/components/common";
import { useFamily } from "@/stores/session";
import { ActivityTable, utcDate } from "./activity";

export function NoticeList({ notices }: { notices: Notice[] }) {
	return notices.length ? (
		<ul className="divide-y divide-slate-200">
			{notices.map((notice) => (
				<li key={notice.id} className="py-3">
					<p className="font-medium">
						{notice.title}
						{!notice.readAt && (
							<span className="ml-2 text-xs font-semibold text-teal-800">
								Unread
							</span>
						)}
					</p>
					<p className="muted">{notice.body}</p>
					<time className="text-xs text-slate-500">
						{dateTime(notice.createdAt)}
					</time>
				</li>
			))}
		</ul>
	) : (
		<p className="muted">No notifications.</p>
	);
}

export function OverviewPage() {
	const { familyId } = useFamily();
	return (
		<>
			<Heading title="Family overview" />
			{familyId ? (
				<FamilyOverview key={familyId} familyId={familyId} />
			) : (
				<Panel title="Set up your family">
					<p className="muted">
						Create a family or accept an invitation to manage child profiles.
					</p>
					<Link className="button primary" to="/family">
						Open families
					</Link>
				</Panel>
			)}
		</>
	);
}

function FamilyOverview({ familyId }: { familyId: string }) {
	const [childId, setChildId] = useState("");
	const overview = useResource<Overview>(`/families/${familyId}/overview`);
	const notices = useResource<Page<Notice>>("/notifications?limit=5");
	const children = overview.data?.children ?? [];
	const current = children.find(({ id }) => id === childId) ?? children[0];
	const activity = useResource<Page<Activity>>(
		current
			? `/children/${current.id}/activities${query({
					from: utcDate(6),
					to: utcDate(),
					kind: "sessions",
					newest: "true",
					limit: 5,
				})}`
			: null,
	);
	const devices = children.flatMap((child) => child.devices);
	return (
		<>
			<Feedback {...overview} />
			{overview.data && (
				<>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<p className="muted">
							{overview.data.date} · {overview.data.timezone}
						</p>
						<button
							type="button"
							className="button"
							onClick={() => {
								overview.reload();
								notices.reload();
								activity.reload();
							}}
						>
							Refresh overview
						</button>
					</div>
					<div className="grid gap-4 sm:grid-cols-3">
						{[
							[FiUsers, "Child profiles", children.length],
							[
								FiMonitor,
								"Online devices",
								`${devices.filter((device) => device.isOnline).length} / ${devices.length}`,
							],
							[
								FiActivity,
								"Screen time today",
								duration(
									children.reduce((total, child) => total + child.seconds, 0),
								),
							],
						].map(([Icon, label, number]) => {
							const MetricIcon = Icon as typeof FiUsers;
							return (
								<div className="panel" key={String(label)}>
									<p className="flex items-center gap-2 text-sm text-slate-600">
										<MetricIcon aria-hidden />
										{String(label)}
									</p>
									<p className="mt-2 text-2xl font-bold">{String(number)}</p>
								</div>
							);
						})}
					</div>
					<Panel title="Children and connected devices">
						{children.length ? (
							<Table headers={["Child", "Screen time", "Devices", "Policy"]}>
								{children.map((child) => (
									<tr key={child.id}>
										<td>
											<Link className="link" to={`/children/${child.id}`}>
												{child.name}
											</Link>
										</td>
										<td>
											{duration(child.seconds)}
											<p className="muted">
												{child.blockedAttempts} blocked attempts
											</p>
										</td>
										<td>
											{child.devices.length
												? child.devices.map((device) => (
														<div key={device.id}>
															<Link
																className="link"
																to={`/devices/${device.id}`}
															>
																{device.name}
															</Link>{" "}
															· {device.isOnline ? "Online" : "Offline"}
														</div>
													))
												: "No devices paired"}
										</td>
										<td>
											<Link className="link" to={`/policies?child=${child.id}`}>
												{child.policy
													? `Version ${child.policy.currentVersion}`
													: "Open policy"}
											</Link>
											{child.policy?.dailyLimitMinutes != null && (
												<p className="muted">
													Default limit {child.policy.dailyLimitMinutes} min
												</p>
											)}
										</td>
									</tr>
								))}
							</Table>
						) : (
							<Link className="link" to="/children">
								Add your first child
							</Link>
						)}
					</Panel>
				</>
			)}
			<div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
				<Panel title="Recent app activity">
					{current ? (
						<>
							<label>
								Child
								<select
									value={current.id}
									onChange={(event) => setChildId(event.target.value)}
								>
									{children.map((child) => (
										<option key={child.id} value={child.id}>
											{child.name}
										</option>
									))}
								</select>
							</label>
							<Feedback {...activity} />
							{activity.data && <ActivityTable items={activity.data.data} />}
							<Link className="link" to={`/activity?child=${current.id}`}>
								Open activity reports
							</Link>
						</>
					) : (
						<p className="muted">
							Activity appears after a paired device reports usage.
						</p>
					)}
				</Panel>
				<Panel title="Recent notifications">
					<Feedback {...notices} />
					{notices.data && <NoticeList notices={notices.data.data} />}
					<Link
						className="link inline-flex items-center gap-2"
						to="/notifications"
					>
						<FiBell aria-hidden />
						Open inbox
					</Link>
				</Panel>
			</div>
		</>
	);
}
