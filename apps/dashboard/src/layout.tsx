import { NavLink, Navigate, Outlet, useNavigate } from "react-router";
import {
	FiActivity,
	FiBell,
	FiGrid,
	FiMonitor,
	FiSettings,
	FiShield,
	FiUsers,
} from "react-icons/fi";
import { send } from "@/api/client";
import { Feedback, useAction } from "@/components/common";
import { useSession } from "@/stores/session";

const links = [
	["/", "Overview", FiGrid],
	["/family", "Families", FiUsers],
	["/children", "Children", FiUsers],
	["/devices", "Devices", FiMonitor],
	["/policies", "Policies", FiShield],
	["/activity", "Activity", FiActivity],
	["/notifications", "Notifications", FiBell],
	["/settings", "Settings", FiSettings],
] as const;

export function Layout() {
	const { profile, familyId, selectFamily, clear } = useSession();
	const action = useAction();
	const navigate = useNavigate();
	if (!profile) return <Navigate to="/login" replace />;
	return (
		<div className="min-h-screen lg:grid lg:grid-cols-[15rem_1fr]">
			<aside className="bg-slate-900 px-4 py-5 text-white lg:sticky lg:top-0 lg:h-screen">
				<div className="mb-5 flex items-center gap-3 px-3 text-xl font-bold">
					<span className="rounded-lg bg-teal-700 p-2">
						<FiShield aria-hidden />
					</span>{" "}
					Guardly
				</div>
				<nav
					aria-label="Main navigation"
					className="flex flex-wrap gap-1 lg:flex-col"
				>
					{links.map(([path, label, Icon]) => (
						<NavLink
							end={path === "/"}
							key={path}
							to={path}
							className={({ isActive }) =>
								`flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${isActive ? "bg-teal-800 text-white" : "text-slate-200 hover:bg-slate-800"}`
							}
						>
							<Icon aria-hidden />
							{label}
						</NavLink>
					))}
				</nav>
			</aside>
			<div className="min-w-0">
				<header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 sm:px-8">
					<label>
						Active family
						<select
							value={familyId}
							onChange={(event) => selectFamily(event.target.value)}
						>
							{!profile.memberships.length && (
								<option value="">No family selected</option>
							)}
							{profile.memberships.map((member) => (
								<option key={member.familyId} value={member.familyId}>
									{member.familyName} · {member.role.toLowerCase()}
								</option>
							))}
						</select>
					</label>
					<div className="flex flex-wrap items-center gap-4">
						<div>
							<p className="font-semibold">{profile.name}</p>
							<p className="muted">{profile.email}</p>
						</div>
						<button
							className="button"
							type="button"
							disabled={action.isPending("logout")}
							onClick={() =>
								action.run("logout", async () => {
									await send("post", "/auth/logout");
									clear();
									navigate("/login", { replace: true });
								})
							}
						>
							Sign out
						</button>
					</div>
				</header>
				<main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-8">
					<Feedback {...action} />
					<Outlet />
				</main>
			</div>
		</div>
	);
}
