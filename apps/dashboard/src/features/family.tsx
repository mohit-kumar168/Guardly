import { useState } from "react";
import { Link } from "react-router";
import { query, send } from "@/api/client";
import type { Child, Family, FamilyDetail, Page } from "@/api/types";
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
import { useFamily, useSession } from "@/stores/session";

type Audit = {
	id: string;
	action: string;
	targetType?: string;
	createdAt: string;
};
function AuditLog({ id }: { id: string }) {
	const [cursor, setCursor] = useState<string>();
	const list = useResource<Page<Audit>>(
		`/families/${id}/audit-logs${query({ cursor, limit: 15 })}`,
	);
	return (
		<Panel title="Audit log">
			<Feedback {...list} />
			{list.data &&
				(list.data.data.length ? (
					<Table headers={["Action", "Target", "When"]}>
						{list.data.data.map((entry) => (
							<tr key={entry.id}>
								<td>{entry.action}</td>
								<td>{entry.targetType || "—"}</td>
								<td>{dateTime(entry.createdAt)}</td>
							</tr>
						))}
					</Table>
				) : (
					<p className="muted">No audit entries.</p>
				))}
			<Pager
				cursor={cursor}
				next={list.data?.page.nextCursor}
				change={setCursor}
			/>
		</Panel>
	);
}

export function FamiliesPage() {
	const { familyId, role } = useFamily();
	const { load, selectFamily, profile } = useSession();
	const family = useResource<FamilyDetail>(
		familyId ? `/families/${familyId}` : null,
	);
	const action = useAction();
	const path = `/families/${familyId}`;
	return (
		<>
			<Heading title="Families" />
			<Feedback {...action} />
			<div className="grid gap-5 xl:grid-cols-2">
				<Panel title="Create a family">
					<Form
						pending={action.isPending("create-family")}
						label="Create family"
						onSubmit={(data, form) =>
							action.run(
								"create-family",
								async () => {
									const created = await send<Family>("post", "/families", {
										name: value(data, "name"),
										timezone: value(data, "timezone"),
									});
									await load();
									selectFamily(created.id);
									form.reset();
								},
								"Family created.",
							)
						}
					>
						<label>
							Family name
							<input name="name" required maxLength={80} />
						</label>
						<label>
							Time zone
							<input
								name="timezone"
								required
								defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone}
							/>
						</label>
					</Form>
				</Panel>
				<Panel title="Accept an invitation">
					<Form
						pending={action.isPending("accept-invite")}
						label="Accept invitation"
						onSubmit={(data, form) =>
							action.run(
								"accept-invite",
								async () => {
									await send("post", "/families/invitations/accept", {
										token: value(data, "token"),
									});
									await load();
									form.reset();
								},
								"Invitation accepted.",
							)
						}
					>
						<label>
							Invitation token
							<input name="token" required minLength={32} maxLength={128} />
						</label>
						{!profile?.emailVerifiedAt && (
							<p className="muted">
								Verify your email in{" "}
								<Link className="link" to="/settings">
									Settings
								</Link>{" "}
								before accepting.
							</p>
						)}
					</Form>
				</Panel>
			</div>
			<Feedback {...family} />
			{family.data && (
				<Panel title={family.data.family.name}>
					<p className="muted">
						{family.data.family.timezone} · {family.data.children.length} child
						profiles
					</p>
					<Table headers={["Member", "Role", "Actions"]}>
						{family.data.members.map((member) => (
							<tr key={member.user.id}>
								<td>{member.user.name}</td>
								<td>{member.role}</td>
								<td>
									<div className="flex flex-wrap gap-2">
										{role === "OWNER" && member.role !== "OWNER" && (
											<button
												type="button"
												className="button danger"
												disabled={action.isPending(`remove-${member.user.id}`)}
												onClick={() => {
													if (
														window.confirm(
															`Remove ${member.user.name} from this family?`,
														)
													)
														void action.run(
															`remove-${member.user.id}`,
															async () => {
																await send(
																	"delete",
																	`${path}/members/${member.user.id}`,
																);
																family.reload();
															},
															"Member removed.",
														);
												}}
											>
												Remove
											</button>
										)}
										{role === "OWNER" && member.role === "GUARDIAN" && (
											<button
												type="button"
												className="button"
												disabled={action.isPending(
													`transfer-${member.user.id}`,
												)}
												onClick={() => {
													if (
														window.confirm(
															`Transfer ownership to ${member.user.name}?`,
														)
													)
														void action.run(
															`transfer-${member.user.id}`,
															async () => {
																await send(
																	"put",
																	`${path}/owner/${member.user.id}`,
																);
																await load();
																family.reload();
															},
															"Ownership transferred.",
														);
												}}
											>
												Transfer ownership
											</button>
										)}
									</div>
								</td>
							</tr>
						))}
					</Table>
					{role === "OWNER" && (
						<>
							<Form
								pending={action.isPending("invite")}
								label="Create invitation"
								onSubmit={(data, form) =>
									action.run(
										"invite",
										async () => {
											await send("post", `${path}/members/invitations`, {
												email: value(data, "email"),
												role: value(data, "role"),
											});
											form.reset();
										},
										"Invitation created. If EMAIL_LOG_PREVIEW is enabled, check the API logs for the token; otherwise, email delivery requires a configured provider.",
									)
								}
							>
								<div className="fields">
									<label>
										Invite email
										<input name="email" type="email" required />
									</label>
									<label>
										Role
										<select name="role">
											<option value="GUARDIAN">Guardian</option>
											<option value="VIEWER">Viewer</option>
										</select>
									</label>
								</div>
							</Form>
							<button
								type="button"
								className="button danger"
								disabled={action.isPending("delete-family")}
								onClick={() => {
									const name = family.data?.family.name;
									if (name && confirmName(name))
										void action.run(
											"delete-family",
											async () => {
												await send("delete", path, undefined, {
													"X-Confirm": name,
												});
												await load();
											},
											"Family deleted.",
										);
								}}
							>
								Delete family and child data
							</button>
						</>
					)}
				</Panel>
			)}
			{role === "OWNER" && familyId && (
				<AuditLog key={familyId} id={familyId} />
			)}
		</>
	);
}

export function ChildFields({ child }: { child?: Child }) {
	return (
		<div className="fields">
			<label>
				Name
				<input name="name" defaultValue={child?.name} maxLength={50} required />
			</label>
			<label>
				Birth year
				<input
					name="birthYear"
					type="number"
					min={1900}
					max={new Date().getFullYear()}
					defaultValue={child?.birthYear ?? ""}
				/>
			</label>
			<label>
				Avatar color (optional hex)
				<input
					name="avatarColor"
					placeholder="#0f766e"
					pattern="#[0-9a-fA-F]{6}"
					defaultValue={child?.avatarColor ?? ""}
				/>
			</label>
		</div>
	);
}

export function childInput(data: FormData) {
	return {
		name: value(data, "name"),
		birthYear: value(data, "birthYear") ? Number(data.get("birthYear")) : null,
		avatarColor: value(data, "avatarColor") || null,
	};
}

export function ChildrenPage() {
	const { familyId, canEdit } = useFamily();
	return familyId ? (
		<ChildrenList key={familyId} id={familyId} canEdit={canEdit} />
	) : (
		<>
			<Heading title="Children" />
			<Link className="link" to="/family">
				Create or join a family
			</Link>
		</>
	);
}

function ChildrenList({ id, canEdit }: { id: string; canEdit: boolean }) {
	const [cursor, setCursor] = useState<string>();
	const path = `/families/${id}/children`;
	const list = useResource<Page<Child>>(`${path}${query({ cursor })}`);
	const action = useAction();
	return (
		<>
			<Heading title="Children" />
			<Feedback {...action} />
			{canEdit && (
				<Panel title="Add a child">
					<Form
						label="Add child"
						pending={action.isPending("create-child")}
						onSubmit={(data, form) =>
							action.run(
								"create-child",
								async () => {
									await send("post", path, childInput(data));
									form.reset();
									setCursor(undefined);
									list.reload();
								},
								"Child profile created.",
							)
						}
					>
						<ChildFields />
					</Form>
				</Panel>
			)}
			<Panel title="Child profiles">
				<Feedback {...list} />
				{list.data &&
					(list.data.data.length ? (
						<Table headers={["Child", "Birth year", "Policy"]}>
							{list.data.data.map((child) => (
								<tr key={child.id}>
									<td>
										<Link className="link" to={`/children/${child.id}`}>
											{child.name}
										</Link>
									</td>
									<td>{child.birthYear ?? "—"}</td>
									<td>
										<Link className="link" to={`/policies?child=${child.id}`}>
											Open policy
										</Link>
									</td>
								</tr>
							))}
						</Table>
					) : (
						<p className="muted">No child profiles in this family.</p>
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
