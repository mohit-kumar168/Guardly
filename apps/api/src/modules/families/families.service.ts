import {
  ApiError,
  generateOpaqueToken,
  hashToken,
  sendEmail,
} from "../../utils";
import { familiesRepository } from "./families.repository";
import type { InvitationInput } from "./families.types";

export const familiesService = {
  create: familiesRepository.create,
  list: familiesRepository.list,
  async get(familyId: string, userId: string) {
    const family = await familiesRepository.find(familyId, userId);
    if (!family) throw ApiError.notFound("Family not found");
    const { familyMembers: members, members: children, ...details } = family;
    return { family: details, members, children };
  },
  async remove(familyId: string, ownerId: string, confirmation?: string) {
    if (
      !confirmation ||
      !(await familiesRepository.remove(familyId, ownerId, confirmation))
    ) {
      throw ApiError.badRequest("Send the current family name in X-Confirm");
    }
  },
  async overview(familyId: string, userId: string, day?: string) {
    const family = await familiesRepository.find(familyId, userId);
    if (!family) throw ApiError.notFound("Family not found");
    const date =
      day ??
      new Intl.DateTimeFormat("sv-SE", { timeZone: family.timezone }).format(
        new Date(),
      );
    const { children, usage } = await familiesRepository.overview(
      familyId,
      new Date(date),
    );
    const byChild = new Map(usage.map(({ childId, _sum }) => [childId, _sum]));
    return {
      date,
      timezone: family.timezone,
      children: children.map((child) => ({
        ...child,
        seconds: byChild.get(child.id)?.seconds ?? 0,
        blockedAttempts: byChild.get(child.id)?.blockedAttempts ?? 0,
      })),
    };
  },

  async invite(familyId: string, userId: string, input: InvitationInput) {
    const token = generateOpaqueToken(32);
    const invite = await familiesRepository.invite(
      familyId,
      userId,
      input,
      hashToken(token),
      new Date(Date.now() + 48 * 3600_000),
    );
    await sendEmail({
      to: input.email,
      subject: "Guardly family invitation",
      text: `Invitation token: ${token}`,
    });
    return invite;
  },
  async accept(userId: string, token: string) {
    if (!(await familiesRepository.accept(hashToken(token), userId))) {
      throw ApiError.gone("Invitation unavailable for this verified account");
    }
  },
  async removeMember(familyId: string, userId: string, actorId: string) {
    if (!(await familiesRepository.removeMember(familyId, userId, actorId))) {
      throw ApiError.conflict("Only a guardian or viewer can be removed");
    }
  },
  async transferOwnership(
    familyId: string,
    ownerId: string,
    successorId: string,
  ) {
    if (ownerId === successorId)
      throw ApiError.badRequest("Choose another guardian");
    try {
      if (
        await familiesRepository.transferOwnership(
          familyId,
          ownerId,
          successorId,
        )
      )
        return;
    } catch (error) {
      if (!(
        typeof error === "object" &&
        error &&
        "code" in error &&
        error.code === "P2025"
      ))
        throw error;
    }
    throw ApiError.conflict(
      "Ownership can only be transferred to an active guardian",
    );
  },
};
