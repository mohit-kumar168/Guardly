import { create } from "zustand";
import { get } from "@/api/client";
import type { Profile } from "@/api/types";

type SessionState = {
	profile: Profile | null;
	familyId: string;
	selectFamily: (id: string) => void;
	load: () => Promise<void>;
	clear: () => void;
};

export const useSession = create<SessionState>((set) => ({
	profile: null,
	familyId: "",
	selectFamily: (familyId) => set({ familyId }),
	async load() {
		const profile = await get<Profile>("/me");
		set((state) => ({
			profile,
			familyId: profile.memberships.some(
				({ familyId }) => familyId === state.familyId,
			)
				? state.familyId
				: (profile.memberships[0]?.familyId ?? ""),
		}));
	},
	clear: () => set({ profile: null, familyId: "" }),
}));

window.addEventListener("guardly-session-ended", () =>
	useSession.getState().clear(),
);

export function useFamily() {
	const familyId = useSession((state) => state.familyId);
	const role = useSession(
		(state) =>
			state.profile?.memberships.find((member) => member.familyId === familyId)
				?.role,
	);
	return { familyId, role, canEdit: role === "OWNER" || role === "GUARDIAN" };
}
