import { Link, Navigate, useNavigate } from "react-router";
import { publicPost } from "@/api/client";
import { Feedback, Form, Heading, value, useAction } from "@/components/common";
import { useSession } from "@/stores/session";

export function AuthPage({
	mode,
}: {
	mode: "login" | "register" | "forgot" | "reset";
}) {
	const action = useAction();
	const navigate = useNavigate();
	const profile = useSession((state) => state.profile);
	const load = useSession((state) => state.load);
	if (profile && (mode === "login" || mode === "register"))
		return <Navigate to="/" replace />;
	const title = {
		login: "Sign in",
		register: "Create parent account",
		forgot: "Recover password",
		reset: "Set a new password",
	}[mode];
	return (
		<main className="mx-auto mt-12 max-w-md px-4 sm:mt-24">
			<section className="panel space-y-5">
				<div className="font-bold text-teal-800">Guardly</div>
				<Heading title={title} />
				<Feedback {...action} />
				<Form
					pending={action.isPending("auth")}
					label={title}
					onSubmit={(data) =>
						action.run(
							"auth",
							async () => {
								const email = value(data, "email");
								const password = String(data.get("password") ?? "");
								if (mode === "forgot")
									return publicPost("/auth/password/forgot", { email });
								if (mode === "reset")
									return publicPost("/auth/password/reset", {
										token: value(data, "token"),
										newPassword: password,
									});
								if (mode === "register") {
									await publicPost("/auth/register", {
										email,
										password,
										name: value(data, "name"),
										confirmPassword: String(data.get("confirmation") ?? ""),
										familyName: value(data, "family") || undefined,
										timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
									});
								} else await publicPost("/auth/login", { email, password });
								await load();
								navigate("/", { replace: true });
							},
							mode === "forgot"
								? "If an eligible account exists, Guardly can send a reset token through its configured email provider."
								: mode === "reset"
									? "Password updated. Sign in with your new password."
									: "",
						)
					}
				>
					{mode === "register" && (
						<>
							<label>
								Name
								<input
									name="name"
									required
									minLength={2}
									maxLength={100}
									autoComplete="name"
								/>
							</label>
							<label>
								Family name (optional)
								<input name="family" maxLength={80} />
							</label>
						</>
					)}
					{mode !== "reset" && (
						<label>
							Email
							<input name="email" type="email" autoComplete="email" required />
						</label>
					)}
					{mode === "reset" && (
						<label>
							Reset token
							<input name="token" required autoComplete="off" />
						</label>
					)}
					{mode !== "forgot" && (
						<label>
							Password
							<input
								name="password"
								type="password"
								required
								minLength={mode === "login" ? 1 : 10}
								autoComplete={
									mode === "login" ? "current-password" : "new-password"
								}
							/>
						</label>
					)}
					{mode === "register" && (
						<label>
							Confirm password
							<input
								name="confirmation"
								type="password"
								required
								autoComplete="new-password"
							/>
						</label>
					)}
				</Form>
				<nav
					className="flex flex-wrap gap-4 text-sm"
					aria-label="Account links"
				>
					{mode !== "login" && (
						<Link className="link" to="/login">
							Sign in
						</Link>
					)}
					{mode === "login" && (
						<>
							<Link className="link" to="/register">
								Create an account
							</Link>
							<Link className="link" to="/forgot">
								Forgot password
							</Link>
						</>
					)}
					{mode === "forgot" && (
						<Link className="link" to="/reset">
							I have a reset token
						</Link>
					)}
				</nav>
			</section>
		</main>
	);
}
