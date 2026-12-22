import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { query, send } from "@/api/client";
import type {
	Child,
	Device,
	DeviceDetail,
	FamilyDetail,
	Page,
} from "@/api/types";
import {
	confirmName,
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
import { ChildFields, childInput } from "./family";

export function DeviceTable({ devices }: { devices: Device[] }) {
	return devices.length ? (
		<Table headers={["Device", "Status", "Last seen", "Policy sync"]}>
			{devices.map((device) => (
				<tr key={device.id}>
					<td>
						<Link className="link" to={`/devices/${device.id}`}>
							{device.name}
						</Link>
						<p className="muted">{device.platform}</p>
					</td>
					<td>
						{device.status === "ACTIVE"
							? device.isOnline
								? "Online"
								: "Offline"
							: device.status}
					</td>
					<td>{dateTime(device.lastSeenAt)}</td>
					<td>
						Desired {device.desiredPolicyVersion} · Applied{" "}
						{device.appliedPolicyVersion || "—"}
					</td>
				</tr>
			))}
		</Table>
	) : (
		<p className="muted">No paired devices match this view.</p>
	);
}

export function DevicesPage() {
	const { familyId } = useFamily();
	return (
		<>
			<Heading title="Devices" />
			{familyId ? (
				<DeviceList key={familyId} familyId={familyId} />
			) : (
				<Link className="link" to="/family">
					Create or join a family
				</Link>
			)}
		</>
	);
}

function DeviceList({ familyId }: { familyId: string }) {
	const [childId, setChildId] = useState("");
	const [status, setStatus] = useState("");
	const [cursor, setCursor] = useState<string>();
	const family = useResource<FamilyDetail>(`/families/${familyId}`);
	const list = useResource<Page<Device>>(
		`/devices${query({ familyId, childId, status, cursor })}`,
	);
	return (
		<Panel title="Paired devices">
			<div className="fields">
				<label>
					Child
					<select
						value={childId}
						onChange={(event) => {
							setChildId(event.target.value);
							setCursor(undefined);
						}}
					>
						<option value="">All children</option>
						{family.data?.children.map((child) => (
							<option key={child.id} value={child.id}>
								{child.name}
							</option>
						))}
					</select>
				</label>
				<label>
					Status
					<select
						value={status}
						onChange={(event) => {
							setStatus(event.target.value);
							setCursor(undefined);
						}}
					>
						<option value="">All statuses</option>
						<option value="ACTIVE">Active</option>
						<option value="PENDING">Pending</option>
						<option value="REVOKED">Revoked</option>
					</select>
				</label>
			</div>
			<Feedback {...family} />
			<Feedback {...list} />
			<button type="button" className="button" onClick={list.reload}>
				Refresh device status
			</button>
			{list.data && <DeviceTable devices={list.data.data} />}
			<Pager
				cursor={cursor}
				next={list.data?.page.nextCursor}
				change={setCursor}
			/>
			<p className="muted">Create pairing codes from a child’s profile.</p>
		</Panel>
	);
}

export function ChildPage() {
	const { childId } = useParams();
	const { familyId, role, canEdit } = useFamily();
	const navigate = useNavigate();
	const child = useResource<Child>(childId ? `/children/${childId}` : null);
	const action = useAction();
	const current = child.data;
	return (
		<>
			<Heading title={current?.name ?? "Child profile"} />
			<Feedback {...child} />
			<Feedback {...action} />
			{current && current.familyId !== familyId && (
				<p className="muted">
					Select this child’s family to manage the profile.
				</p>
			)}
			{current && current.familyId === familyId && (
				<>
					<Panel title="Profile">
						{canEdit ? (
							<Form
								key={current.id}
								pending={action.isPending("save-child")}
								label="Save profile"
								onSubmit={(data) =>
									action.run(
										"save-child",
										async () => {
											await send(
												"patch",
												`/children/${current.id}`,
												childInput(data),
											);
											child.reload();
										},
										"Child profile updated.",
									)
								}
							>
								<ChildFields child={current} />
							</Form>
						) : (
							<p className="muted">
								Birth year {current.birthYear ?? "not provided"}
							</p>
						)}
						<div className="flex flex-wrap gap-3">
							<Link className="button" to={`/policies?child=${current.id}`}>
								Open policy
							</Link>
							<Link className="button" to={`/activity?child=${current.id}`}>
								View activity
							</Link>
							{role === "OWNER" && (
								<button
									type="button"
									className="button danger"
									disabled={action.isPending("delete-child")}
									onClick={() => {
										if (confirmName(current.name))
											void action.run("delete-child", async () => {
												await send(
													"delete",
													`/children/${current.id}`,
													undefined,
													{ "X-Confirm": current.name },
												);
												navigate("/children");
											});
									}}
								>
									Delete child
								</button>
							)}
						</div>
					</Panel>
					<ChildDevices key={current.id} child={current} canEdit={canEdit} />
				</>
			)}
		</>
	);
}

function ChildDevices({ child, canEdit }: { child: Child; canEdit: boolean }) {
	const action = useAction();
	const [pairing, setPairing] = useState<{
		code: string;
		expiresAt: string;
		qrPayload: string;
	}>();
	const [cursor, setCursor] = useState<string>();
	const list = useResource<Page<Device>>(
		`/devices${query({ childId: child.id, familyId: child.familyId, cursor })}`,
	);
	return (
		<>
			{canEdit && (
				<Panel title="Pair a device">
					<Feedback {...action} />
					<Form
						pending={action.isPending("pair")}
						label="Generate pairing code"
						onSubmit={(data) =>
							action.run("pair", async () => {
								setPairing(
									await send("post", `/children/${child.id}/pairings`, {
										platformHint: value(data, "platform") || undefined,
									}),
								);
							})
						}
					>
						<label>
							Platform
							<select name="platform">
								<option value="">Any platform</option>
								<option>ANDROID</option>
								<option>IOS</option>
								<option>BROWSER</option>
							</select>
						</label>
					</Form>
					{pairing && (
						<div className="rounded-lg border border-teal-200 bg-teal-50 p-4">
							<p className="font-mono text-2xl font-semibold">{pairing.code}</p>
							<p className="muted">
								Single use · Expires {dateTime(pairing.expiresAt)}
							</p>
							<details className="mt-2">
								<summary>Pairing QR payload</summary>
								<pre className="overflow-auto text-xs">{pairing.qrPayload}</pre>
							</details>
						</div>
					)}
				</Panel>
			)}
			<Panel title="Child devices">
				<Feedback {...list} />
				<button type="button" className="button" onClick={list.reload}>
					Refresh devices
				</button>
				{list.data && <DeviceTable devices={list.data.data} />}
				<Pager
					cursor={cursor}
					next={list.data?.page.nextCursor}
					change={setCursor}
				/>
			</Panel>
		</>
	);
}

export function DevicePage() {
	const { deviceId } = useParams();
	const { familyId, canEdit } = useFamily();
	const detail = useResource<DeviceDetail>(
		deviceId ? `/devices/${deviceId}` : null,
	);
	const family = useResource<FamilyDetail>(
		familyId ? `/families/${familyId}` : null,
	);
	const action = useAction();
	const result = detail.data;
	const inFamily = Boolean(
		result &&
			family.data?.children.some((child) => child.id === result.device.childId),
	);
	const [preview, setPreview] = useState(false);
	const compiled = useResource<Record<string, unknown> | null>(
		preview && inFamily ? `/devices/${deviceId}/policy-preview` : null,
	);
	return (
		<>
			<Heading title={result?.device.name ?? "Device"} />
			<Feedback {...detail} />
			<Feedback {...family} />
			<Feedback {...action} />
			{result && !inFamily && family.data && (
				<p className="muted">
					Select this device’s family to view its details.
				</p>
			)}
			{result && inFamily && (
				<>
					<Panel title="Status and policy sync">
						<p>
							{result.device.platform} · {result.device.enforcementTier} ·{" "}
							{result.device.status} ·{" "}
							{result.device.isOnline ? "Online" : "Offline"}
						</p>
						<p>
							Saved version {result.sync.desiredPolicyVersion} · Applied or
							partial version {result.sync.appliedPolicyVersion || "—"}
						</p>
						{result.latestDelivery && (
							<p>
								Device reported v{result.latestDelivery.version} ·{" "}
								{result.latestDelivery.status.toLowerCase()}
							</p>
						)}
						<p className="muted">
							Acknowledged {dateTime(result.sync.lastAckAt)} · Last heartbeat{" "}
							{dateTime(result.latestHeartbeat?.at ?? result.device.lastSeenAt)}
						</p>
						{result.latestHeartbeat && (
							<p className="muted">
								Battery {result.latestHeartbeat.batteryPct ?? "—"} · Network{" "}
								{result.latestHeartbeat.netType ?? "—"} · App{" "}
								{result.latestHeartbeat.appVersion ?? "—"}
							</p>
						)}
						<div className="flex flex-wrap gap-2">
							<button
								className="button"
								type="button"
								onClick={() => {
									detail.reload();
									if (preview) compiled.reload();
								}}
							>
								Refresh
							</button>
							<Link
								className="button"
								to={`/policies?child=${result.device.childId}`}
							>
								Open child policy
							</Link>
							<button
								type="button"
								className="button"
								onClick={() => setPreview(!preview)}
							>
								{preview ? "Hide compiled policy" : "Inspect compiled policy"}
							</button>
						</div>
						{preview && (
							<>
								<Feedback {...compiled} />
								<p className="muted">
									This preview shows what the server compiles. Check the
									acknowledgement above for what the device reported.
								</p>
								{compiled.data && (
									<pre className="max-h-96 overflow-auto rounded-md bg-slate-100 p-3 text-xs">
										{JSON.stringify(compiled.data, null, 2)}
									</pre>
								)}
								{compiled.data === null && (
									<p className="muted">No active policy for this device.</p>
								)}
							</>
						)}
					</Panel>
					<Panel title="Reported capabilities">
						{result.capabilities.length ? (
							<Table headers={["Capability", "State", "Details"]}>
								{result.capabilities.map((cap) => (
									<tr key={cap.key}>
										<td>{cap.key}</td>
										<td>{cap.state}</td>
										<td>
											{[cap.reason, cap.requiredAction]
												.filter(Boolean)
												.join(" · ") || "—"}
										</td>
									</tr>
								))}
							</Table>
						) : (
							<p className="muted">
								This device has not reported capabilities.
							</p>
						)}
					</Panel>
					{canEdit && result.device.status !== "REVOKED" && (
						<Panel title="Manage device">
							<Form
								key={result.device.id}
								pending={action.isPending("save-device")}
								label="Save device"
								onSubmit={(data) =>
									action.run(
										"save-device",
										async () => {
											await send("patch", `/devices/${deviceId}`, {
												name: value(data, "name"),
												childId: value(data, "childId"),
											});
											detail.reload();
											if (preview) compiled.reload();
										},
										"Device updated.",
									)
								}
							>
								<label>
									Name
									<input
										name="name"
										maxLength={100}
										required
										defaultValue={result.device.name}
									/>
								</label>
								<label>
									Assigned child
									<select name="childId" defaultValue={result.device.childId}>
										{family.data?.children.map((child) => (
											<option key={child.id} value={child.id}>
												{child.name}
											</option>
										))}
									</select>
								</label>
							</Form>
							<button
								type="button"
								className="button danger"
								disabled={action.isPending("revoke-device")}
								onClick={() => {
									if (window.confirm("Revoke this device’s access?"))
										void action.run(
											"revoke-device",
											async () => {
												await send("post", `/devices/${deviceId}/revoke`, {});
												detail.reload();
											},
											"Device revoked.",
										);
								}}
							>
								Revoke device
							</button>
						</Panel>
					)}
				</>
			)}
		</>
	);
}
