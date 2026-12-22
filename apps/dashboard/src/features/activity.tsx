import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
	Bar,
	BarChart,
	CartesianGrid,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from "recharts";
import { query } from "@/api/client";
import type { Activity, Device, FamilyDetail, Page, Report } from "@/api/types";
import {
	allPages,
	dateTime,
	duration,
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
import { useFamily } from "@/stores/session";

export function utcDate(daysAgo = 0) {
	return new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);
}

export function ActivityTable({ items }: { items: Activity[] }) {
	return items.length ? (
		<Table headers={["Activity", "When", "Duration", "Details"]}>
			{items.map((item) => (
				<tr key={item.id}>
					<td>{item.appName || item.appKey || item.domain || item.subject}</td>
					<td>
						{dateTime(item.startedAt ?? item.visitedAt ?? item.occurredAt)}
					</td>
					<td>
						{item.durationSec != null || item.activeSec != null
							? duration(item.durationSec ?? item.activeSec ?? 0)
							: "—"}
					</td>
					<td>
						{[item.source, item.kind, item.reason, item.blocked && "Blocked"]
							.filter(Boolean)
							.join(" · ") || "—"}
					</td>
				</tr>
			))}
		</Table>
	) : (
		<p className="muted">No activity matches the selected filters.</p>
	);
}

export function ActivityPage() {
	const { familyId, role } = useFamily();
	const family = useResource<FamilyDetail>(
		familyId ? `/families/${familyId}` : null,
	);
	const [params, setParams] = useSearchParams();
	const child =
		family.data?.children.find(({ id }) => id === params.get("child")) ??
		family.data?.children[0];
	return (
		<>
			<Heading title="Activity & analytics" />
			<Feedback {...family} />
			{!familyId ? (
				<Link className="link" to="/family">
					Create or join a family
				</Link>
			) : family.data && !child ? (
				<Link className="link" to="/children">
					Add a child to view reports
				</Link>
			) : null}
			{child && (
				<>
					<div className="panel">
						<label className="max-w-sm">
							Child
							<select
								value={child.id}
								onChange={(event) => setParams({ child: event.target.value })}
							>
								{family.data?.children.map((item) => (
									<option key={item.id} value={item.id}>
										{item.name}
									</option>
								))}
							</select>
						</label>
					</div>
					<Reports
						key={child.id}
						childId={child.id}
						familyId={familyId}
						timezone={family.data?.family.timezone ?? "UTC"}
						canExport={role === "OWNER"}
					/>
				</>
			)}
		</>
	);
}

function Reports({
	childId,
	familyId,
	timezone,
	canExport,
}: {
	childId: string;
	familyId: string;
	timezone: string;
	canExport: boolean;
}) {
	const [filters, setFilters] = useState({
		from: utcDate(6),
		to: utcDate(),
		deviceId: "",
		groupBy: "day",
		kind: "sessions",
	});
	const [cursor, setCursor] = useState<string>();
	const action = useAction();
	const base = `/children/${childId}`;
	const dates = {
		from: filters.from,
		to: filters.to,
		deviceId: filters.deviceId,
	};
	const devices = useResource<Page<Device>>(
		`/devices${query({ familyId, childId, limit: 100 })}`,
	);
	const report = useResource<Report>(
		`${base}/usage${query({ ...dates, groupBy: filters.groupBy })}`,
	);
	const scopedFeed = { ...dates, kind: filters.kind };
	const feed = useResource<Page<Activity>>(
		`${base}/activities${query({ ...scopedFeed, cursor, newest: "true" })}`,
	);
	return (
		<>
			<Panel title="Report filters">
				<Feedback {...action} />
				<Feedback {...devices} />
				<Form
					label="Apply filters"
					onSubmit={(data) =>
						action.run("filters", async () => {
							const from = value(data, "from"),
								to = value(data, "to");
							if (
								Date.parse(to) < Date.parse(from) ||
								Date.parse(to) - Date.parse(from) > 399 * 86400_000
							)
								throw new Error(
									"Choose a date range of up to 400 days, with the start before the end.",
								);
							setCursor(undefined);
							setFilters({
								from,
								to,
								deviceId: value(data, "device"),
								groupBy: value(data, "groupBy"),
								kind: value(data, "kind"),
							});
						})
					}
				>
					<div className="fields">
						<label>
							From
							<input
								name="from"
								type="date"
								required
								defaultValue={filters.from}
							/>
						</label>
						<label>
							Through
							<input name="to" type="date" required defaultValue={filters.to} />
						</label>
						<label>
							Device
							<select
								aria-label="Device"
								name="device"
								defaultValue={filters.deviceId}
							>
								<option value="">All devices</option>
								{devices.data?.data.map((item) => (
									<option value={item.id} key={item.id}>
										{item.name}
									</option>
								))}
							</select>
						</label>
						<label>
							Group usage by
							<select name="groupBy" defaultValue={filters.groupBy}>
								<option value="day">Day</option>
								<option value="week">Week</option>
								<option value="hour">Hour</option>
								<option value="app">App</option>
								<option value="category">App category</option>
								<option value="domain">Website</option>
							</select>
						</label>
						<label>
							Activity kind
							<select name="kind" defaultValue={filters.kind}>
								<option value="sessions">App sessions</option>
								<option value="visits">Website visits</option>
								<option value="blockedAttempts">Blocked attempts</option>
							</select>
						</label>
					</div>
				</Form>
				<p className="muted">
					Usage buckets follow the family time zone ({timezone}). Raw activity
					dates are filtered in UTC.
				</p>
			</Panel>
			<Panel
				title={
					filters.groupBy === "domain" ? "Website usage" : "Screen-time usage"
				}
			>
				<Feedback {...report} />
				{report.data &&
					(report.data.series.length ? (
						<>
							<div className="h-64">
								<ResponsiveContainer width="100%" height="100%">
									<BarChart data={report.data.series.slice(0, 60)}>
										<CartesianGrid strokeDasharray="3 3" vertical={false} />
										<XAxis
											dataKey="key"
											minTickGap={35}
											tick={{ fontSize: 12 }}
										/>
										<YAxis tick={{ fontSize: 12 }} />
										<Tooltip formatter={(entry) => `${entry} seconds`} />
										<Bar dataKey="seconds" name="Usage" fill="#0f766e" />
									</BarChart>
								</ResponsiveContainer>
							</div>
							{report.data.series.length > 60 && (
								<p className="muted">
									Chart shows the first 60 groups. The table shows all report
									groups.
								</p>
							)}
							<Table
								headers={[
									"Group",
									"Usage",
									"Recorded events",
									"Blocked attempts",
								]}
							>
								{report.data.series.map((row) => (
									<tr key={row.key}>
										<td>{row.key}</td>
										<td>{duration(row.seconds)}</td>
										<td>{row.events}</td>
										<td>{row.blockedAttempts}</td>
									</tr>
								))}
							</Table>
						</>
					) : (
						<p className="muted">
							No usage has been reported for this selection.
						</p>
					))}
			</Panel>
			<Panel title="Activity records">
				<Feedback {...feed} />
				{feed.data && <ActivityTable items={feed.data.data} />}
				<Pager
					cursor={cursor}
					next={feed.data?.page.nextCursor}
					change={setCursor}
				/>
				{canExport && (
					<button
						type="button"
						className="button"
						disabled={action.isPending("export")}
						onClick={() =>
							action.run(
								"export",
								async () => {
									const entries = await allPages<Activity>(
										`${base}/activity-export${query(scopedFeed)}`,
									);
									const url = URL.createObjectURL(
										new Blob([JSON.stringify(entries, null, 2)], {
											type: "application/json",
										}),
									);
									const link = document.createElement("a");
									link.href = url;
									link.download = `guardly-${filters.kind}-${filters.from}-${filters.to}.json`;
									link.click();
									setTimeout(() => URL.revokeObjectURL(url), 1000);
								},
								"Activity export downloaded.",
							)
						}
					>
						Export filtered activity
					</button>
				)}
			</Panel>
		</>
	);
}
