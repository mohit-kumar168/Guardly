import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { query, send } from "@/api/client";
import type {
	Device,
	FamilyDetail,
	Page,
	Policy,
	PolicyDocument,
	Revision,
} from "@/api/types";
import { weekdays } from "@/api/types";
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
import { useFamily } from "@/stores/session";
import { DeviceTable } from "../devices";
import { AppRules } from "./app-rules";
import { WebsiteRules } from "./website-rules";
import { Schedules } from "./schedules";
import { Overrides } from "./overrides";
import type { PolicyUpdate } from "./shared";

export function PoliciesPage() {
	const { familyId, canEdit } = useFamily();
	const [params, setParams] = useSearchParams();
	const family = useResource<FamilyDetail>(
		familyId ? `/families/${familyId}` : null,
	);
	const children = family.data?.children ?? [];
	const child =
		children.find(({ id }) => id === params.get("child")) ?? children[0];
	return (
		<>
			<Heading title="Policies" />
			<Feedback {...family} />
			{!familyId ? (
				<Link className="link" to="/family">
					Create or join a family
				</Link>
			) : family.data && !child ? (
				<Link className="link" to="/children">
					Add a child to configure a policy
				</Link>
			) : null}
			{child && (
				<>
					<div className="panel">
						<label className="max-w-sm">
							Child
							<select
								value={child.id}
								onChange={(event) => {
									setParams({ child: event.target.value });
								}}
							>
								{children.map((item) => (
									<option key={item.id} value={item.id}>
										{item.name}
									</option>
								))}
							</select>
						</label>
					</div>
					<PolicyWorkspace
						key={child.id}
						childId={child.id}
						familyId={familyId}
						canEdit={canEdit}
					/>
				</>
			)}
		</>
	);
}

function PolicyWorkspace({
	childId,
	familyId,
	canEdit,
}: {
	childId: string;
	familyId: string;
	canEdit: boolean;
}) {
	const path = `/children/${childId}`;
	const policy = useResource<Policy>(`${path}/policy`);
	const devices = useResource<Page<Device>>(
		`/devices${query({ familyId, childId, limit: 100 })}`,
	);
	const [deviceId, setDeviceId] = useState("");
	const activeDevices =
		devices.data?.data.filter((device) => device.status === "ACTIVE") ?? [];
	const selectedDevice = activeDevices.find((device) => device.id === deviceId);
	const [cursor, setCursor] = useState<string>();
	const history = useResource<Page<Revision>>(
		`${path}/policy/versions${query({ cursor })}`,
	);
	const [revision, setRevision] = useState<number>();
	const older = useResource<Revision>(
		revision ? `${path}/policy/versions/${revision}` : null,
	);
	function refresh() {
		policy.reload();
		devices.reload();
		history.reload();
	}
	return (
		<>
			<Feedback {...policy} />
			{!!activeDevices.length && (
				<label>
					Controls for
					<select
						value={selectedDevice?.id ?? ""}
						onChange={(event) => setDeviceId(event.target.value)}
					>
						<option value="">All platforms</option>
						{activeDevices.map((device) => (
							<option key={device.id} value={device.id}>
								{device.name} ({device.platform})
							</option>
						))}
					</select>
				</label>
			)}
			{policy.data && (
				<PolicyEditor
					key={policy.data.version}
					policy={policy.data}
					device={selectedDevice}
					path={path}
					canEdit={canEdit}
					refresh={refresh}
				/>
			)}
			<Panel title="Device synchronization">
				<button type="button" className="button" onClick={devices.reload}>
					Refresh acknowledgements
				</button>
				<p className="muted">
					Devices report their applied version after syncing. Platform support
					and permissions determine which rules a device can enforce.
				</p>
				<Feedback {...devices} />
				{devices.data && <DeviceTable devices={devices.data.data} />}
			</Panel>
			<Panel title="Policy history">
				<Feedback {...history} />
				{history.data?.data.length ? (
					<Table headers={["Version", "Published", "Note"]}>
						{history.data.data.map((row) => (
							<tr key={row.id}>
								<td>
									<button
										type="button"
										className="link"
										onClick={() => setRevision(row.version)}
									>
										Version {row.version}
									</button>
								</td>
								<td>{dateTime(row.createdAt)}</td>
								<td>{row.changeNote || "—"}</td>
							</tr>
						))}
					</Table>
				) : (
					<p className="muted">No published revisions to show.</p>
				)}
				<Pager
					cursor={cursor}
					next={history.data?.page.nextCursor}
					change={setCursor}
				/>
				<Feedback {...older} />
				{older.data && (
					<details open>
						<summary>Version {older.data.version} document</summary>
						<pre className="max-h-80 overflow-auto bg-slate-100 p-3 text-xs">
							{JSON.stringify(older.data.document, null, 2)}
						</pre>
					</details>
				)}
			</Panel>
		</>
	);
}

function PolicyEditor({
	policy,
	device,
	path,
	canEdit,
	refresh,
}: {
	policy: Policy;
	device?: Device;
	path: string;
	canEdit: boolean;
	refresh: () => void;
}) {
	const [draft, setDraft] = useState(policy.document);
	const action = useAction();
	const dirty = draft !== policy.document;
	const browser =
		!!device &&
		["BROWSER", "CHROME", "EDGE", "FIREFOX"].includes(device.platform);
	const ios = device?.platform === "IOS";
	const supports = (key: string) =>
		device?.capabilities?.find((cap) => cap.key === key)?.state !==
		"UNSUPPORTED";
	const edit: PolicyUpdate | undefined = canEdit ? setDraft : undefined;
	const installed = useResource<{ appId: string; label: string }[]>(
		`${path}/apps`,
	);
	const catalog =
		useResource<{ appKey: string; label: string; category: string }[]>(
			"/catalog/apps",
		);
	return (
		<>
			<Panel title={`Published policy v${policy.version}`}>
				{device && (
					<p>
						Controls are filtered for {device.name}. Publishing updates the
						child’s shared policy.
					</p>
				)}
				{policy.warnings.map((warning) => (
					<p
						key={`${warning.code}-${warning.deviceId ?? warning.message}`}
						className="rounded bg-amber-50 p-2 text-sm text-amber-900"
					>
						{warning.message}
					</p>
				))}
				<Feedback {...action} />
				{dirty && (
					<p role="status" className="muted">
						Unpublished changes. Publish to save these rules and advance the
						desired version.
					</p>
				)}
				{canEdit && dirty && (
					<Form
						label="Publish policy"
						pending={action.isPending("publish")}
						onSubmit={(data) =>
							action.run(
								"publish",
								async () => {
									await send("put", `${path}/policy`, {
										baseVersion: policy.version,
										document: draft,
										changeNote: value(data, "note") || undefined,
									});
									refresh();
								},
								"Policy published.",
							)
						}
					>
						<label>
							Change note (optional)
							<input name="note" maxLength={300} />
						</label>
					</Form>
				)}
				<button
					type="button"
					className="button"
					disabled={action.isPending("publish")}
					onClick={() => {
						if (
							!dirty ||
							window.confirm("Discard unpublished changes and reload?")
						) {
							setDraft(policy.document);
							refresh();
						}
					}}
				>
					Reload published policy
				</button>
			</Panel>
			{supports("SCREEN_TIME_LIMIT") && (
				<Panel title="Screen-time limits">
					{edit ? (
						<Form
							label="Stage limits"
							onSubmit={(data) => {
								const limits: PolicyDocument["screenTime"]["dailyLimitMinutes"] =
									{};
								for (const day of ["DEFAULT", ...weekdays] as const)
									if (value(data, day)) limits[day] = Number(data.get(day));
								edit({
									...draft,
									timezone: value(data, "timezone"),
									timezoneMode:
										value(data, "mode") === "followDevice"
											? "followDevice"
											: "fixed",
									dayResetTime: value(data, "reset"),
									screenTime: {
										...draft.screenTime,
										dailyLimitMinutes: limits,
									},
								});
							}}
						>
							<p className="muted">
								Minutes per day. Leave a field blank to clear the limit. A
								weekday value overrides the default.
							</p>
							<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
								{(["DEFAULT", ...weekdays] as const).map((day) => (
									<label key={day}>
										{day === "DEFAULT" ? "Default daily limit" : day}
										<input
											name={day}
											type="number"
											min={0}
											max={1440}
											defaultValue={draft.screenTime.dailyLimitMinutes[day]}
										/>
									</label>
								))}
							</div>
							<div className="fields">
								<label>
									Policy time zone
									<input
										name="timezone"
										defaultValue={draft.timezone}
										required
									/>
								</label>
								<label>
									Time zone mode
									<select name="mode" defaultValue={draft.timezoneMode}>
										<option value="fixed">Fixed</option>
										<option value="followDevice">Follow device</option>
									</select>
								</label>
								<label>
									Usage day starts at
									<input
										type="time"
										name="reset"
										defaultValue={draft.dayResetTime}
										required
									/>
								</label>
							</div>
						</Form>
					) : (
						<p className="muted">
							{Object.entries(draft.screenTime.dailyLimitMinutes)
								.map(([day, minutes]) => `${day}: ${minutes} min`)
								.join(" · ") || "No daily limits."}
						</p>
					)}
				</Panel>
			)}
			<Feedback {...installed} />
			<Feedback {...catalog} />
			<datalist id="known-apps">
				{Array.from(
					new Map([
						...(catalog.data ?? []).map(
							(app) => [app.appKey, app.label] as const,
						),
						...(installed.data ?? []).map(
							(app) => [app.appId, app.label] as const,
						),
					]),
				).map(([id, label]) => (
					<option value={id} key={id}>
						{label}
					</option>
				))}
			</datalist>
			{!browser && supports("APP_BLOCK") && (
				<AppRules
					document={draft}
					edit={edit}
					ios={ios}
					allowLimits={supports("APP_DAILY_LIMIT")}
				/>
			)}
			{supports("WEB_DOMAIN_BLOCK") && (
				<WebsiteRules document={draft} edit={edit} exactOnly={ios} />
			)}
			{supports("SCHEDULE") && (
				<Schedules document={draft} edit={edit} webOnly={browser || ios} />
			)}
			{!ios && !browser && (
				<Overrides
					document={draft}
					path={path}
					disabled={!canEdit || dirty || action.isPending("publish")}
					refresh={refresh}
				/>
			)}
		</>
	);
}
