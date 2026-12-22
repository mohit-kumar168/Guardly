export type Role = "OWNER" | "GUARDIAN" | "VIEWER";
export type Family = { id: string; name: string; timezone: string };
export type Profile = {
	id: string;
	name: string;
	email: string;
	emailVerifiedAt: string | null;
	memberships: { familyId: string; familyName: string; role: Role }[];
};
export type Child = {
	id: string;
	name: string;
	familyId: string;
	birthYear: number | null;
	avatarColor: string | null;
};
export type Member = { role: Role; user: { id: string; name: string } };
export type FamilyDetail = {
	family: Family;
	members: Member[];
	children: Child[];
};
export type Page<T> = {
	data: T[];
	page: { nextCursor: string | null; hasMore: boolean };
};
export type Device = {
	capabilities?: { key: string; state: string }[];
	id: string;
	name: string;
	childId: string;
	platform: string;
	enforcementTier: string;
	status: string;
	isOnline: boolean;
	lastSeenAt: string | null;
	desiredPolicyVersion: number;
	appliedPolicyVersion: number;
	lastAckAt: string | null;
};
export type DeviceDetail = {
	latestDelivery?: { version: number; status: string } | null;
	device: Device;
	capabilities: {
		key: string;
		state: string;
		reason?: string;
		requiredAction?: string;
	}[];
	sync: Pick<
		Device,
		"desiredPolicyVersion" | "appliedPolicyVersion" | "lastAckAt"
	>;
	latestHeartbeat: {
		at: string;
		batteryPct: number | null;
		appVersion: string | null;
		netType: string | null;
	} | null;
};
export type Overview = {
	date: string;
	timezone: string;
	children: {
		id: string;
		name: string;
		seconds: number;
		blockedAttempts: number;
		devices: Pick<
			Device,
			"id" | "name" | "platform" | "isOnline" | "lastSeenAt"
		>[];
		policy: { dailyLimitMinutes: number | null; currentVersion: number } | null;
	}[];
};
export type Notice = {
	id: string;
	title: string;
	body: string;
	createdAt: string;
	readAt: string | null;
};
export type Session = {
	id: string;
	createdAt: string;
	lastUsedAt: string;
	expiresAt: string;
};
export type Report = {
	series: {
		key: string;
		seconds: number;
		events: number;
		blockedAttempts: number;
	}[];
};
export type Activity = {
	id: string;
	deviceId: string;
	appKey?: string;
	appName?: string;
	domain?: string;
	subject?: string;
	startedAt?: string;
	visitedAt?: string;
	occurredAt?: string;
	durationSec?: number;
	activeSec?: number;
	reason?: string;
	blocked?: boolean;
	source?: string;
	kind?: string;
};
export type AppReference = {
	androidPackage?: string;
	iosSelectionToken?: string;
	catalogId?: string;
	label?: string;
};
export type AppRule = {
	app: AppReference;
	action: "BLOCK" | "LIMIT" | "ALLOW";
	dailyLimitMinutes?: number;
	schedules?: string[];
};
export const weekdays = [
	"MON",
	"TUE",
	"WED",
	"THU",
	"FRI",
	"SAT",
	"SUN",
] as const;
export type Weekday = (typeof weekdays)[number];
export type Schedule = {
	id: string;
	name: string;
	kind: "BEDTIME" | "SCHOOL" | "CUSTOM";
	days: Weekday[];
	start: string;
	end: string;
	effect:
		| "BLOCK_ALL_EXCEPT_ALLOWED"
		| "BLOCK_APPS"
		| "BLOCK_WEB"
		| "LIMIT_APPS_TO_ALLOWLIST";
	targets?: AppReference[];
	enabled: boolean;
};
export type Domain = { domain: string; includeSubdomains: boolean };
export type PolicyDocument = {
	childId: string;
	version: number;
	timezone: string;
	timezoneMode: "fixed" | "followDevice";
	dayResetTime: string;
	screenTime: {
		dailyLimitMinutes: Partial<Record<"DEFAULT" | Weekday, number>>;
	};
	apps: {
		mode: "DENYLIST" | "ALLOWLIST";
		rules: AppRule[];
		alwaysAllowed: AppReference[];
		categoryRules: {
			category: string;
			action: "BLOCK" | "LIMIT";
			dailyLimitMinutes?: number;
		}[];
	};
	web: {
		mode: "DENYLIST" | "ALLOWLIST";
		allowedDomains: Domain[];
		blockedDomains: Domain[];
	};
	schedules: Schedule[];
	exceptions: {
		id: string;
		kind: string;
		validUntil: string;
		extraMinutes?: number;
	}[];
	emergency?: { lock: boolean; until?: string; message?: string };
};
export type Policy = {
	version: number;
	document: PolicyDocument;
	warnings: { code: string; message: string; deviceId?: string }[];
};
export type Revision = {
	id: string;
	version: number;
	createdAt: string;
	changeNote: string | null;
	document: PolicyDocument;
};
