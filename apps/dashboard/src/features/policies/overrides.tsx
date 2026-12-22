import { useState } from "react";
import { Feedback, Form, Panel, Table, value } from "@/components/common";
import { send } from "@/api/client";
import type { PolicyDocument } from "@/api/types";
import { dateTime, useAction } from "@/components/common";
const kinds = [
	"EXTEND_DAILY_LIMIT",
	"EXTEND_APP_LIMIT",
	"LIFT_SCHEDULE",
	"UNBLOCK_APP",
	"UNBLOCK_DOMAIN",
] as const;
export function Overrides({
	document,
	path,
	disabled,
	refresh,
}: {
	document: PolicyDocument;
	path: string;
	disabled: boolean;
	refresh: () => void;
}) {
	const [kind, setKind] = useState<(typeof kinds)[number]>(kinds[0]);
	const action = useAction();
	const active = document.exceptions.filter(
		(item) => Date.parse(item.validUntil) > Date.now(),
	);
	const locked =
		document.emergency?.lock &&
		(!document.emergency.until ||
			Date.parse(document.emergency.until) > Date.now());
	return (
		<Panel title="Temporary overrides">
			<Feedback {...action} />
			<p className="muted">
				{locked
					? `Emergency lock requested until ${dateTime(document.emergency?.until)}.`
					: "No active emergency lock."}
			</p>
			{active.length ? (
				<Table headers={["Exception", "Extra minutes", "Expires"]}>
					{active.map((item) => (
						<tr key={item.id}>
							<td>{item.kind.replaceAll("_", " ").toLowerCase()}</td>
							<td>{item.extraMinutes ?? "—"}</td>
							<td>{dateTime(item.validUntil)}</td>
						</tr>
					))}
				</Table>
			) : (
				<p className="muted">No active temporary exceptions.</p>
			)}
			{!disabled && (
				<>
					<Form
						label="Grant exception and publish"
						pending={action.isPending("exception")}
						onSubmit={(data) =>
							action.run(
								"exception",
								async () => {
									const validUntil = new Date(
										Date.now() + Number(data.get("hours")) * 3600000,
									).toISOString();
									await send("post", `${path}/exceptions`, {
										kind,
										validUntil,
										extraMinutes: kind.startsWith("EXTEND")
											? Number(data.get("minutes"))
											: undefined,
										app:
											kind.endsWith("_APP") || kind === "EXTEND_APP_LIMIT"
												? { androidPackage: value(data, "app") }
												: undefined,
										domain:
											kind === "UNBLOCK_DOMAIN"
												? value(data, "domain")
												: undefined,
										scheduleId:
											kind === "LIFT_SCHEDULE"
												? value(data, "schedule")
												: undefined,
									});
									refresh();
								},
								"Temporary exception published.",
							)
						}
					>
						<div className="fields">
							<label>
								Exception
								<select
									value={kind}
									onChange={(event) =>
										setKind(event.target.value as typeof kind)
									}
								>
									{kinds.map((item) => (
										<option value={item} key={item}>
											{item.replaceAll("_", " ").toLowerCase()}
										</option>
									))}
								</select>
							</label>
							<label>
								Expires after (hours)
								<input
									name="hours"
									type="number"
									min={1}
									max={24}
									defaultValue={1}
									required
								/>
							</label>
							{kind.startsWith("EXTEND") && (
								<label>
									Additional minutes
									<input
										name="minutes"
										type="number"
										min={1}
										max={720}
										defaultValue={15}
										required
									/>
								</label>
							)}
							{(kind === "UNBLOCK_APP" || kind === "EXTEND_APP_LIMIT") && (
								<label>
									Android package
									<input name="app" list="known-apps" required />
								</label>
							)}
							{kind === "UNBLOCK_DOMAIN" && (
								<label>
									Domain
									<input name="domain" required />
								</label>
							)}
							{kind === "LIFT_SCHEDULE" && (
								<label>
									Schedule
									<select name="schedule" required>
										<option value="">Select a schedule</option>
										{document.schedules.map((item) => (
											<option key={item.id} value={item.id}>
												{item.name}
											</option>
										))}
									</select>
								</label>
							)}
						</div>
					</Form>
					{locked ? (
						<button
							type="button"
							className="button"
							disabled={action.isPending("unlock")}
							onClick={() =>
								action.run(
									"unlock",
									async () => {
										await send("post", `${path}/emergency-lock`, {
											lock: false,
										});
										refresh();
									},
									"Unlock published.",
								)
							}
						>
							Publish emergency unlock
						</button>
					) : (
						<Form
							label="Publish emergency lock"
							pending={action.isPending("lock")}
							onSubmit={(data) => {
								if (window.confirm("Publish an emergency lock for this child?"))
									void action.run(
										"lock",
										async () => {
											await send("post", `${path}/emergency-lock`, {
												lock: true,
												until: new Date(
													Date.now() + Number(data.get("minutes")) * 60000,
												).toISOString(),
												message: value(data, "message") || undefined,
											});
											refresh();
										},
										"Emergency lock published.",
									);
							}}
						>
							<div className="fields">
								<label>
									Lock duration (minutes)
									<input
										name="minutes"
										type="number"
										min={1}
										max={1440}
										defaultValue={30}
										required
									/>
								</label>
								<label>
									Message (optional)
									<input name="message" maxLength={300} />
								</label>
							</div>
						</Form>
					)}
				</>
			)}
		</Panel>
	);
}
