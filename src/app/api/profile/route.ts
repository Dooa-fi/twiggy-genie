import { handle, readJson, requireSession, requireUser } from "@/lib/http";
import { profileInput, publicProfile, updateProfile } from "@/lib/profile";

export const GET = handle(async (request) => ({ user: publicProfile(await requireUser(request)) }));

export const PATCH = handle(async (request) => {
  const user = await requireSession(request);
  return { user: publicProfile(await updateProfile(user, await readJson(request, profileInput))) };
});
