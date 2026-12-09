import { TRPCError } from "@trpc/server";
import { Role } from "~/generated/prisma/client";
import { createTRPCRouter, userProcedure } from "~/server/api/trpc";
import { REWINDS, canSeeRewind, periodLabel, type RewindId } from "~/server/utils/rewind/config";
import { getRewind } from "~/server/utils/user/getRewind";
import { getMyMemberships } from "~/server/utils/user/getMyMemberships";
import { getMyBookings } from "~/server/utils/user/getMyBookings";
import { getProfilePrefill } from "~/server/utils/user/getProfilePrefill";
import { profileSchema, rewindIdSchema } from "~/utils/zodSchemas";

const rewindOpenFor = (id: RewindId, role: Role) => canSeeRewind(id, new Date(), role === Role.ADMIN);

export const userRouter = createTRPCRouter({
  /** The rewinds the user can open, newest first. */
  getAvailableRewinds: userProcedure.query(({ ctx }) =>
    [...REWINDS]
      .sort((a, b) => b.opensAt.getTime() - a.opensAt.getTime())
      .filter((r) => rewindOpenFor(r, ctx.session.user.role))
      .map(({ sport, period }) => ({ sport, period, label: periodLabel({ sport, period }) }))
  ),
  getRewind: userProcedure.input(rewindIdSchema).query(({ ctx, input }) => {
    if (!rewindOpenFor(input, ctx.session.user.role)) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Året som gått hittades inte" });
    }
    return getRewind(ctx.prisma, ctx.session.user.email, input);
  }),
  getMyBookings: userProcedure.query(({ ctx }) => getMyBookings(ctx.prisma, ctx.session.user.email)),
  getMyMemberships: userProcedure.query(({ ctx }) =>
    getMyMemberships(ctx.prisma, ctx.session.user.email)
  ),
  getProfilePrefill: userProcedure.query(({ ctx }) =>
    getProfilePrefill(ctx.prisma, ctx.session.user.email)
  ),
  updateProfile: userProcedure.input(profileSchema).mutation(async ({ ctx, input }) => {
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    await ctx.prisma.user.update({
      where: { id: ctx.session.user.id },
      data: {
        firstName,
        lastName,
        phone: input.phone.trim(),
        name: `${firstName} ${lastName}`
      }
    });
    return { status: 200 as const };
  }),
  deleteAccount: userProcedure.mutation(async ({ ctx }) => {
    const userId = ctx.session.user.id;
    // Bookings, payments, refunds and memberships stay; they are matched by email.
    await ctx.prisma.$transaction([
      ctx.prisma.session.deleteMany({ where: { userId } }),
      ctx.prisma.account.deleteMany({ where: { userId } }),
      ctx.prisma.passkey.deleteMany({ where: { userId } }),
      // Devices stay subscribed, but no longer belong to the account
      ctx.prisma.pushDevice.updateMany({ where: { userId }, data: { userId: null } }),
      ctx.prisma.user.deleteMany({ where: { id: userId } })
    ]);
    return { status: 200 as const };
  })
});
