import { useState } from "react";
import { Feedback, Form, Panel, Table, value } from "@/components/common";
import type { Domain, PolicyDocument } from "@/api/types";
import type { PolicyUpdate } from "./shared";
type Website = Domain & { action: "ALLOW" | "BLOCK" };
export function WebsiteRules({
	document,
	edit,
	exactOnly = false,
}: {
	document: PolicyDocument;
	edit?: PolicyUpdate;
	exactOnly?: boolean;
}) {
	const { web } = document;
	const [selected, setSelected] = useState<Website>();
	const rules: Website[] = [
		...web.blockedDomains.map((entry) => ({
			...entry,
			action: "BLOCK" as const,
		})),
		...web.allowedDomains.map((entry) => ({
			...entry,
			action: "ALLOW" as const,
		})),
	];
	function save(next: Website[]) {
		const domains = (action: Website["action"]) =>
			next
				.filter((rule) => rule.action === action)
				.map(({ domain, includeSubdomains }) => ({
					domain,
					includeSubdomains,
				}));
		edit?.({
			...document,
			web: {
				...web,
				blockedDomains: domains("BLOCK"),
				allowedDomains: domains("ALLOW"),
			},
		});
	}
	const [error, setError] = useState("");
	return (
		<Panel title="Website restrictions">
			<p className="muted">
				Add the domains you want to block or allow. Use a domain such as
				example.org.
			</p>
			{rules.length ? (
				<Table headers={["Domain", "Action", "Subdomains", "Actions"]}>
					{rules.map((rule) => (
						<tr key={`${rule.action}:${rule.domain}`}>
							<td>{rule.domain}</td>
							<td>{rule.action}</td>
							<td>{rule.includeSubdomains ? "Included" : "Exact only"}</td>
							<td>
								{edit && (
									<div className="flex gap-2">
										<button
											type="button"
											className="button"
											onClick={() => {
												setSelected(rule);
												setError("");
											}}
										>
											Edit
										</button>
										<button
											type="button"
											className="button danger"
											onClick={() => {
												save(
													rules.filter(
														(item) =>
															item.domain !== rule.domain ||
															item.action !== rule.action,
													),
												);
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
				<p className="muted">No manual website rules.</p>
			)}
			{edit && (
				<>
					<Feedback error={error} />
					<Form
						key={selected?.domain ?? "new"}
						label={selected ? "Stage website change" : "Stage website rule"}
						onSubmit={(data, form) => {
							const domain = value(data, "domain")
								.toLowerCase()
								.replace(/\.$/, "");
							if (!/^[^\s/:@?#*]+\.[^\s/:@?#*]+$/u.test(domain)) {
								setError(
									"Enter a domain without a scheme, path, port or wildcard.",
								);
								return;
							}
							const remaining = rules.filter(
								(rule) =>
									!selected ||
									rule.domain !== selected.domain ||
									rule.action !== selected.action,
							);
							if (remaining.some((rule) => rule.domain === domain)) {
								setError("That domain already has a rule.");
								return;
							}
							save([
								...remaining,
								{
									domain,
									action: value(data, "action") === "ALLOW" ? "ALLOW" : "BLOCK",
									includeSubdomains: data.has("subdomains"),
								},
							]);
							setError("");
							setSelected(undefined);
							form.reset();
						}}
					>
						<div className="fields">
							<label>
								Domain
								<input
									name="domain"
									required
									maxLength={254}
									defaultValue={selected?.domain}
								/>
							</label>
							<label>
								Website action
								<select name="action" defaultValue={selected?.action}>
									<option>BLOCK</option>
									<option>ALLOW</option>
								</select>
							</label>
							{!exactOnly && (
								<label className="flex-row items-center">
									<input
										type="checkbox"
										name="subdomains"
										defaultChecked={selected?.includeSubdomains ?? true}
									/>
									Include subdomains
								</label>
							)}
						</div>
					</Form>
					{selected && (
						<button
							type="button"
							className="button"
							onClick={() => {
								setSelected(undefined);
								setError("");
							}}
						>
							Cancel edit
						</button>
					)}
					<Form
						label="Stage website mode"
						onSubmit={(data) =>
							edit({
								...document,
								web: {
									...web,
									mode:
										value(data, "mode") === "ALLOWLIST"
											? "ALLOWLIST"
											: "DENYLIST",
								},
							})
						}
					>
						<label>
							Website mode
							<select name="mode" defaultValue={web.mode}>
								<option value="DENYLIST">Block selected domains</option>
								<option value="ALLOWLIST">Allow only selected domains</option>
							</select>
						</label>
					</Form>
				</>
			)}
		</Panel>
	);
}
