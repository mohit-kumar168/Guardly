import { useState } from "react";
import { Feedback, Form, Panel, Table, value } from "@/components/common";
import {
	weekdays,
	type PolicyDocument,
	type Schedule,
	type Weekday,
} from "@/api/types";
import type { PolicyUpdate } from "./shared";
const effects = [
	"BLOCK_ALL_EXCEPT_ALLOWED",
	"BLOCK_APPS",
	"BLOCK_WEB",
	"LIMIT_APPS_TO_ALLOWLIST",
] as const;

export function Schedules({
	document,
	edit,
	webOnly = false,
}: {
	document: PolicyDocument;
	edit?: PolicyUpdate;
	webOnly?: boolean;
}) {
	const [selected, setSelected] = useState<Schedule>();
	const [error, setError] = useState("");
	return (
		<Panel title="Bedtime and schedules">
			{document.schedules.length ? (
				<Table headers={["Schedule", "Days", "Hours", "Effect", "Actions"]}>
					{document.schedules.map((schedule) => (
						<tr key={schedule.id}>
							<td>
								{schedule.name}
								{!schedule.enabled && " (disabled)"}
							</td>
							<td>{schedule.days.join(", ")}</td>
							<td>
								{schedule.start}–{schedule.end}
							</td>
							<td>{schedule.effect.replaceAll("_", " ").toLowerCase()}</td>
							<td>
								{edit && (
									<div className="flex gap-2">
										<button
											type="button"
											className="button"
											onClick={() => setSelected(schedule)}
										>
											Edit
										</button>
										<button
											type="button"
											className="button danger"
											onClick={() => {
												edit({
													...document,
													schedules: document.schedules.filter(
														({ id }) => id !== schedule.id,
													),
												});
												setSelected(undefined);
											}}
										>
											Remove
										</button>
									</div>
								)}
							</td>
						</tr>
					))}
				</Table>
			) : (
				<p className="muted">No schedules configured.</p>
			)}
			{edit && (
				<>
					<Feedback error={error} />
					<Form
						key={selected?.id ?? "new"}
						label={selected ? "Stage schedule change" : "Stage schedule"}
						onSubmit={(data, form) => {
							const days = data.getAll("days") as Weekday[];
							const start = value(data, "start"),
								end = value(data, "end");
							if (!days.length || start === end) {
								setError(
									"Pick at least one day and different start and end times.",
								);
								return;
							}
							const effect = value(data, "effect") as Schedule["effect"];
							const packages = value(data, "packages")
								.split(",")
								.map((item) => item.trim())
								.filter(Boolean);
							if (
								effect === "BLOCK_APPS" &&
								!packages.length &&
								!selected?.targets?.length
							) {
								setError("Enter at least one package to block.");
								return;
							}
							const schedule: Schedule = {
								id: selected?.id ?? crypto.randomUUID(),
								name: value(data, "name"),
								kind: value(data, "kind") as Schedule["kind"],
								days,
								start,
								end,
								effect,
								targets: packages.length
									? packages.map((androidPackage) => ({ androidPackage }))
									: selected?.targets?.filter((app) => !app.androidPackage),
								enabled: data.has("enabled"),
							};
							edit({
								...document,
								schedules: selected
									? document.schedules.map((item) =>
											item.id === selected.id ? schedule : item,
										)
									: [...document.schedules, schedule],
							});
							setError("");
							setSelected(undefined);
							form.reset();
						}}
					>
						<div className="fields">
							<label>
								Schedule name
								<input
									name="name"
									required
									maxLength={80}
									defaultValue={selected?.name}
								/>
							</label>
							<label>
								Kind
								<select name="kind" defaultValue={selected?.kind}>
									<option>BEDTIME</option>
									<option>SCHOOL</option>
									<option>CUSTOM</option>
								</select>
							</label>
							<label>
								Starts
								<input
									name="start"
									type="time"
									required
									defaultValue={selected?.start ?? "21:00"}
								/>
							</label>
							<label>
								Ends
								<input
									name="end"
									type="time"
									required
									defaultValue={selected?.end ?? "07:00"}
								/>
							</label>
							<label>
								Schedule action
								<select
									name="effect"
									defaultValue={webOnly ? "BLOCK_WEB" : selected?.effect}
								>
									{effects
										.filter((effect) => !webOnly || effect === "BLOCK_WEB")
										.map((effect) => (
											<option value={effect} key={effect}>
												{effect.replaceAll("_", " ").toLowerCase()}
											</option>
										))}
								</select>
							</label>
							<label>
								Target packages for app blocking
								<input
									name="packages"
									placeholder="Comma-separated packages"
									defaultValue={selected?.targets
										?.flatMap((app) =>
											app.androidPackage ? [app.androidPackage] : [],
										)
										.join(", ")}
								/>
							</label>
						</div>
						<fieldset className="flex flex-wrap gap-3">
							<legend className="mb-1 text-sm font-medium">Days</legend>
							{weekdays.map((day) => (
								<label key={day} className="flex-row items-center">
									<input
										name="days"
										type="checkbox"
										value={day}
										defaultChecked={
											selected ? selected.days.includes(day) : true
										}
									/>
									{day}
								</label>
							))}
						</fieldset>
						<label className="flex-row items-center">
							<input
								name="enabled"
								type="checkbox"
								defaultChecked={selected?.enabled ?? true}
							/>
							Enabled
						</label>
					</Form>
					{selected && (
						<button
							type="button"
							className="button"
							onClick={() => setSelected(undefined)}
						>
							Cancel edit
						</button>
					)}
				</>
			)}
		</Panel>
	);
}
