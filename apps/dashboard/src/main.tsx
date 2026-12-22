import axios from "axios/dist/browser/axios.cjs";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router";
import { errorMessage } from "@/api/client";
import { Feedback } from "@/components/common";
import { ActivityPage } from "@/features/activity";
import { AuthPage } from "@/features/auth";
import { ChildPage, DevicePage, DevicesPage } from "@/features/devices";
import { ChildrenPage, FamiliesPage } from "@/features/family";
import { OverviewPage } from "@/features/overview";
import { PoliciesPage } from "@/features/policies";
import { NotificationsPage, SettingsPage } from "@/features/settings";
import { Layout } from "@/layout";
import { useSession } from "@/stores/session";

const router = createBrowserRouter([
	{ path: "/login", element: <AuthPage mode="login" /> },
	{ path: "/register", element: <AuthPage mode="register" /> },
	{ path: "/forgot", element: <AuthPage mode="forgot" /> },
	{ path: "/reset", element: <AuthPage mode="reset" /> },
	{
		element: <Layout />,
		children: [
			{ index: true, element: <OverviewPage /> },
			{ path: "/family", element: <FamiliesPage /> },
			{ path: "/children", element: <ChildrenPage /> },
			{ path: "/children/:childId", element: <ChildPage /> },
			{ path: "/devices", element: <DevicesPage /> },
			{ path: "/devices/:deviceId", element: <DevicePage /> },
			{ path: "/policies", element: <PoliciesPage /> },
			{ path: "/activity", element: <ActivityPage /> },
			{ path: "/notifications", element: <NotificationsPage /> },
			{ path: "/settings", element: <SettingsPage /> },
			{
				path: "*",
				element: (
					<p>
						Page unavailable.{" "}
						<Link className="link" to="/">
							Open overview
						</Link>
					</p>
				),
			},
		],
	},
]);

function App() {
	const [attempt, setAttempt] = useState(0);
	const [state, setState] = useState<{
		ready: boolean;
		error?: string;
		attempt?: number;
	}>({ ready: false });
	useEffect(() => {
		let mounted = true;
		useSession
			.getState()
			.load()
			.then(
				() => {
					if (mounted) setState({ ready: true, attempt });
				},
				(error: unknown) => {
					if (mounted)
						setState(
							axios.isAxiosError(error) && error.response?.status === 401
								? { ready: true, attempt }
								: { ready: false, attempt, error: errorMessage(error) },
						);
				},
			);
		return () => {
			mounted = false;
		};
	}, [attempt]);
	if (state.ready && state.attempt === attempt)
		return <RouterProvider router={router} />;
	return (
		<main className="panel mx-auto mt-16 max-w-md space-y-4">
			<h1 className="text-xl font-bold">Guardly</h1>
			<Feedback error={state.error} loading={!state.error} />
			{state.error && (
				<button
					type="button"
					className="button"
					onClick={() => {
						setState({ ready: false });
						setAttempt((current) => current + 1);
					}}
				>
					Retry connection
				</button>
			)}
		</main>
	);
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
