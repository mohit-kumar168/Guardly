import { randomUUID } from "node:crypto";
import { ApiError, buildCursorPage, type CursorQuery } from "../../utils";
import { buildDefaultPolicyDocument } from "../policy/policy.service";
import { childrenRepository } from "./children.repository";
import type { ChildInput } from "./children.types";

export const childrenService = {
  async list(familyId: string, query: CursorQuery) {
    return buildCursorPage(
      await childrenRepository.list(familyId, query),
      query.limit,
    );
  },
  async get(familyId: string, childId: string) {
    const child = await childrenRepository.find(familyId, childId);
    if (!child) throw ApiError.notFound("Child not found");
    return child;
  },
  async create(familyId: string, actorId: string, input: ChildInput) {
    const { timezone } = await childrenRepository.familyTimezone(familyId);
    return childrenRepository.create(
      familyId,
      actorId,
      input,
      buildDefaultPolicyDocument(randomUUID(), { timezone }),
    );
  },
  update: childrenRepository.update,
  async remove(
    familyId: string,
    childId: string,
    actorId: string,
    confirmation: string | undefined,
  ) {
    if (
      !confirmation ||
      !(await childrenRepository.remove(
        familyId,
        childId,
        actorId,
        confirmation,
      ))
    ) {
      throw ApiError.badRequest("Send the current child name in X-Confirm");
    }
  },
};
