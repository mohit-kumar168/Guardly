import { useState } from "react";
import { Form, Panel, Table, value } from "@/components/common";
import type { AppReference, AppRule, PolicyDocument } from "@/api/types";
import type { PolicyUpdate } from "./shared";
const nameOf = (app: AppReference) =>
	app.label || app.androidPackage || app.catalogId || "iOS selection";
export function AppRules({
	document,
	edit,
	ios = false,
	allowLimits = true,
}: {
	document: PolicyDocument;
	edit?: PolicyUpdate;
	ios?: boolean;
	allowLimits?: boolean;
}) {
	const { apps } = document;
	const [index, setIndex] = useState<number>();
	const selected = index === undefined ? undefined : apps.rules[index];
	const save = (next: PolicyDocument["apps"]) =>
		edit?.({ ...document, apps: next });
	return (
		<Panel title="App restrictions">
			<p className="muted">
				App mode {apps.mode.toLowerCase()}. Use an installed or catalog package,
				or type the Android package name.
			</p>
			{apps.rules.length ? (
				<Table headers={["App", "Rule", "Daily minutes", "Actions"]}>
					{apps.rules.map((rule, i) => (
						<tr key={JSON.stringify(rule.app)}>
							<td>{nameOf(rule.app)}</td>
							<td>{rule.action}</td>
							<td>{rule.dailyLimitMinutes ?? "—"}</td>
							<td>
								{edit && (
									<div className="flex gap-2">
										<button
											type="button"
											className="button"
											onClick={() => setIndex(i)}
										>
											Edit
										</button>
										<button
											type="button"
											className="button danger"
											onClick={() => {
												save({
													...apps,
													rules: apps.rules.filter((_, pos) => pos !== i),
												});
												setIndex(undefined);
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
				<p className="muted">No app rules.</p>
			)}
			{edit && (
				<>
					<AppRuleForm
						key={index ?? "new"}
						rule={selected}
						ios={ios}
						allowLimits={allowLimits}
						onSave={(rule) => {
							const rules = [...apps.rules];
							const target =
								index ??
								rules.findIndex(
									(item) =>
										(rule.app.androidPackage &&
											item.app.androidPackage === rule.app.androidPackage) ||
										(rule.app.iosSelectionToken &&
											item.app.iosSelectionToken ===
												rule.app.iosSelectionToken),
								);
							if (target >= 0) rules[target] = rule;
							else rules.push(rule);
							save({ ...apps, rules });
							setIndex(undefined);
						}}
					/>
					{index !== undefined && (
						<button
							type="button"
							className="button"
							onClick={() => setIndex(undefined)}
						>
							Cancel edit
						</button>
					)}
					{!ios && (
						<>
							<Form
								label="Stage app mode"
								onSubmit={(data) =>
									save({
										...apps,
										mode:
											value(data, "mode") === "ALLOWLIST"
												? "ALLOWLIST"
												: "DENYLIST",
									})
								}
							>
								<label>
									App mode
									<select name="mode" defaultValue={apps.mode}>
										<option value="DENYLIST">Block selected apps</option>
										<option value="ALLOWLIST">Allow only selected apps</option>
									</select>
								</label>
							</Form>
							<details>
								<summary>Always-allowed apps and app categories</summary>
								<div className="mt-3 space-y-3">
									<Form
										label="Add always-allowed app"
										onSubmit={(data, form) => {
											const androidPackage = value(data, "package");
											if (
												!apps.alwaysAllowed.some(
													(app) => app.androidPackage === androidPackage,
												)
											)
												save({
													...apps,
													alwaysAllowed: [
														...apps.alwaysAllowed,
														{ androidPackage },
													],
												});
											form.reset();
										}}
									>
										<label>
											Android package
											<input
												name="package"
												list="known-apps"
												maxLength={200}
												required
											/>
										</label>
									</Form>
									{apps.alwaysAllowed.map((app, i) => (
										<div
											key={JSON.stringify(app)}
											className="flex items-center gap-2"
										>
											{nameOf(app)}
											<button
												type="button"
												className="button danger"
												onClick={() =>
													save({
														...apps,
														alwaysAllowed: apps.alwaysAllowed.filter(
															(_, pos) => pos !== i,
														),
													})
												}
											>
												Remove
											</button>
										</div>
									))}
									<Form
										label="Stage category rule"
										onSubmit={(data) => {
											const category = value(data, "category");
											const action =
												value(data, "action") === "LIMIT" ? "LIMIT" : "BLOCK";
											save({
												...apps,
												categoryRules: [
													...apps.categoryRules.filter(
														(r) => r.category !== category,
													),
													{
														category,
														action,
														dailyLimitMinutes:
															action === "LIMIT"
																? Number(data.get("minutes"))
																: undefined,
													},
												],
											});
										}}
									>
										<div className="fields">
											<label>
												App category
												<select name="category">
													{[
														"SOCIAL",
														"GAMES",
														"VIDEO",
														"EDUCATION",
														"PRODUCTIVITY",
														"COMMUNICATION",
														"BROWSERS",
														"OTHER",
													].map((category) => (
														<option key={category}>{category}</option>
													))}
												</select>
											</label>
											<label>
												Action
												<select name="action">
													<option>BLOCK</option>
													<option>LIMIT</option>
												</select>
											</label>
											<label>
												Minutes for limit
												<input
													name="minutes"
													type="number"
													min={1}
													max={1440}
													defaultValue={30}
													required
												/>
											</label>
										</div>
									</Form>
									{apps.categoryRules.map((rule) => (
										<div
											key={rule.category}
											className="flex items-center gap-2"
										>
											{rule.category} · {rule.action}{" "}
											{rule.dailyLimitMinutes ?? ""}
											<button
												type="button"
												className="button danger"
												onClick={() =>
													save({
														...apps,
														categoryRules: apps.categoryRules.filter(
															(item) => item.category !== rule.category,
														),
													})
												}
											>
												Remove
											</button>
										</div>
									))}
								</div>
							</details>
						</>
					)}
				</>
			)}
		</Panel>
	);
}

function AppRuleForm({
	rule,
	ios,
	allowLimits,
	onSave,
}: {
	rule?: AppRule;
	ios: boolean;
	allowLimits: boolean;
	onSave: (value: AppRule) => void;
}) {
	const [action, setAction] = useState(rule?.action ?? "BLOCK");
	return (
		<Form
			label={rule ? "Stage app change" : "Stage app rule"}
			onSubmit={(data, form) => {
				onSave({
					...rule,
					app: {
						...rule?.app,
						androidPackage: ios
							? rule?.app.androidPackage
							: value(data, "package") || undefined,
						iosSelectionToken: ios
							? value(data, "selection")
							: rule?.app.iosSelectionToken,
					},
					action,
					dailyLimitMinutes:
						action === "LIMIT" ? Number(data.get("minutes")) : undefined,
				});
				if (!rule) form.reset();
			}}
		>
			<div className="fields">
				{ios ? (
					<label>
						iOS selection ID
						<input
							name="selection"
							required
							maxLength={2048}
							defaultValue={rule?.app.iosSelectionToken}
						/>
					</label>
				) : (
					<label>
						Android package
						<input
							name="package"
							list="known-apps"
							maxLength={200}
							required={!rule?.app.iosSelectionToken && !rule?.app.catalogId}
							defaultValue={rule?.app.androidPackage}
						/>
					</label>
				)}
				<label>
					App action
					<select
						value={action}
						onChange={(event) =>
							setAction(event.target.value as AppRule["action"])
						}
					>
						<option>BLOCK</option>
						{allowLimits && <option>LIMIT</option>}
						<option>ALLOW</option>
					</select>
				</label>
				{action === "LIMIT" && (
					<label>
						Daily minutes
						<input
							name="minutes"
							type="number"
							required
							min={1}
							max={1440}
							defaultValue={rule?.dailyLimitMinutes ?? 30}
						/>
					</label>
				)}
			</div>
		</Form>
	);
}
