import { MembershipType, Sport, StripePaymentStatus, type Prisma } from "~/generated/prisma/client";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { adminProcedure, createTRPCRouter } from "~/server/api/trpc";
import { addFamilyMember } from "~/server/utils/admin/addFamilyMember";
import { getActiveMember } from "~/server/utils/admin/getActiveMember";
import { getMemberDetails } from "~/server/utils/admin/getMemberDetails";
import {
  adminMemberFormatter,
  getActiveMembers
} from "~/server/utils/admin/getActiveMembers";
import {
  adminSingleEventFormatter,
  getEvent
} from "~/server/utils/admin/getEvent";
import {
  formatEventParticipant,
  getEventParticipantById
} from "~/server/utils/admin/getEventParticipantById";
import { adminEventFormatter, getEvents } from "~/server/utils/admin/getEvents";
import { getMemberList, getMemberSeasons } from "~/server/utils/admin/memberList";
import { getRewindTrips, getSiriusMatchCandidates, linkTrip } from "~/server/utils/admin/rewindTrips";
import {
  releaseExpiredSeatHolds,
  withFreeSeat
} from "~/server/utils/busCapacity";
import { sendEventConfirmationEmail } from "~/server/utils/email/sendEventConfirmationEmail";
import { sendMemberConfirmationEmail } from "~/server/utils/email/sendMemberConfirmationEmail";
import {
  BUS_CANCELLED_MESSAGE,
  isBusCancelled
} from "~/server/utils/tripCancellation/isCancelled";
import {
  cancelTrip,
  cancellationOverview,
  retryCancellationRefunds
} from "~/server/utils/tripCancellation";
import { findOrCreateMember } from "~/server/utils/member/findOrCreateMember";
import { normaliseEmail } from "~/utils/email";
import { awayGamePaths, revalidatePages } from "~/server/utils/revalidate";
import { isMembershipOnSale } from "~/server/utils/membership";
import {
  addFamilyMemberSchema,
  adminAddMemberSchema,
  adminAddParticipantSchema,
  cancelReasonSchema,
  memberListViewSchema,
  updateMemberSchema,
  updateParticipantSchema
} from "~/utils/zodSchemas";

export type AdminUserProfile = Prisma.UserGetPayload<{
  select: {
    id: true;
    firstName: true;
    lastName: true;
    phone: true;
    email: true;
    eventParticipations: {
      include: {
        event: true;
        stripePayments: true;
        stripeRefunds: true;
      };
    };
  };
  where: {
    id: true;
  };
}>;

export const adminRouter = createTRPCRouter({
  /** Past trips and how the rewind sees them (match, sport), for fixing unmatched ones. */
  getRewindTrips: adminProcedure.query(({ ctx }) => getRewindTrips(ctx.prisma)),
  getSiriusMatchCandidates: adminProcedure
    .input(z.object({ eventId: z.string() }))
    .query(({ ctx, input }) => getSiriusMatchCandidates(ctx.prisma, input.eventId)),
  linkTrip: adminProcedure
    .input(
      z.object({
        eventId: z.string(),
        siriusMatchId: z.string().nullable(),
        sport: z.nativeEnum(Sport).nullable()
      })
    )
    .mutation(({ ctx, input }) => linkTrip(ctx.prisma, input)),
  getEvents: adminProcedure.query(async () => {
    const events = await getEvents();
    return events.map(adminEventFormatter);
  }),
  getEvent: adminProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input }) => {
      const event = await getEvent(input.id);
      return adminSingleEventFormatter(event);
    }),
  /** "Ställ in bussen": cancels the bus and refunds everyone on it in full. Again = retry. */
  cancelBus: adminProcedure
    .input(z.object({ busId: z.string(), reason: cancelReasonSchema }))
    .mutation(({ ctx, input }) =>
      cancelTrip(ctx, { busId: input.busId }, input.reason || null)
    ),
  /** "Ställ in resa": cancels the trip and all its buses, and refunds everyone in full. Again = retry. */
  cancelEvent: adminProcedure
    .input(z.object({ eventId: z.string(), reason: cancelReasonSchema }))
    .mutation(({ ctx, input }) =>
      cancelTrip(ctx, { eventId: input.eventId }, input.reason || null)
    ),
  /** "Försök igen" on the "Återbetalningar" card. */
  retryCancellationRefunds: adminProcedure
    .input(z.object({ eventId: z.string() }))
    .mutation(({ ctx, input }) => retryCancellationRefunds(ctx, input.eventId)),
  getCancellation: adminProcedure
    .input(z.object({ eventId: z.string() }))
    .query(({ ctx, input }) => cancellationOverview(ctx.prisma, input.eventId)),
  checkInParticipant: adminProcedure
    .input(z.object({ id: z.string(), checkedIn: z.boolean() }))
    .mutation(async ({ input, ctx }) => {
      const res = await ctx.prisma.participant.update({
        where: {
          id: input.id
        },
        data: {
          checkedIn: input.checkedIn
        }
      });
      return res.checkedIn;
    }),
  getMemberSeasons: adminProcedure.query(({ ctx }) => getMemberSeasons(ctx.prisma)),
  getMemberList: adminProcedure.input(memberListViewSchema).query(({ ctx, input }) => getMemberList(ctx.prisma, input)),
  getActiveMembers: adminProcedure.query(async () => {
    const activeMembers = await getActiveMembers();
    return activeMembers.map(adminMemberFormatter);
  }),
  getEventParticipantById: adminProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input }) => {
      const participant = await getEventParticipantById(input.id);
      if (!participant) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Participant not found"
        });
      }
      return formatEventParticipant(participant);
    }),
  changeBus: adminProcedure
    .input(z.object({ busId: z.string(), participantId: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const participant = await ctx.prisma.participant.findUnique({
        where: {
          id: input.participantId
        },
        include: {
          event: { select: { cancelledAt: true } },
          bus: { select: { cancelledAt: true } }
        }
      });

      if (!participant) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Participant not found"
        });
      }

      // A seat on a cancelled bus is being refunded; it can't move to another bus
      if (isBusCancelled(participant.bus, participant.event)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: BUS_CANCELLED_MESSAGE
        });
      }

      if (participant.busId === input.busId) {
        return "ok";
      }

      await releaseExpiredSeatHolds(ctx.prisma, ctx.stripe, participant.eventId);

      await withFreeSeat(ctx.prisma, participant.eventId, input.busId, (tx) =>
        tx.participant.update({
          where: {
            id: participant.id
          },
          data: {
            busId: input.busId
          }
        })
      );
      await revalidatePages(awayGamePaths([participant.eventId]));

      return "ok";
    }),
  updateEventParticipant: adminProcedure
    .input(updateParticipantSchema)
    .mutation(async ({ input, ctx }) => {
      const participant = await getEventParticipantById(input.id);
      if (!participant) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Participant not found"
        });
      }
      await ctx.prisma.participant.update({
        where: { id: input.id },
        data: {
          email: input.email ?? undefined,
          phone: input.phone ?? undefined
        }
      });
    }),
  getMemberById: adminProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ input, ctx }) => {
      const member = await getMemberDetails(ctx.prisma, input.id);
      if (!member) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Member not found"
        });
      }
      return member;
    }),
  sendMemberLink: adminProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input }) => {
      const member = await getActiveMember(input.id);
      if (!member || !member.memberships[0]) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Member not found"
        });
      }
      await sendMemberConfirmationEmail(member, member.memberships[0]);
    }),
  sendParticipantEmail: adminProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ input }) => {
      const participant = await getEventParticipantById(input.id);
      if (!participant) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Participant not found"
        });
      }
      await sendEventConfirmationEmail(participant, {
        transferred: participant.transfers.length > 0
      });
    }),
  updateMember: adminProcedure
    .input(updateMemberSchema)
    .mutation(async ({ input, ctx }) => {
      const taken = await ctx.prisma.member.findFirst({
        where: { email: input.email, id: { not: input.id } },
        select: { id: true }
      });
      if (taken) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "E-postadressen används redan av en annan medlem."
        });
      }
      await ctx.prisma.member.update({
        where: { id: input.id },
        data: {
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email,
          phone: input.phone
        }
      });
    }),
  addFamilyMember: adminProcedure
    .input(addFamilyMemberSchema)
    .mutation(async ({ input }) => {
      await addFamilyMember(input);
    }),
  addParticipant: adminProcedure
    .input(adminAddParticipantSchema)
    .mutation(async ({ input, ctx }) => {
      const { firstName, lastName, eventId, ...rest } = input;

      await releaseExpiredSeatHolds(ctx.prisma, ctx.stripe, eventId);

      const participant = await withFreeSeat(
        ctx.prisma,
        eventId,
        rest.busId,
        async (tx) => {
          const created = await tx.participant.create({
            data: {
              ...rest,
              name: `${firstName} ${lastName}`,
              userEmail: rest.email,
              payAmount: 0,
              eventId
            }
          });

          await tx.stripePayment.create({
            data: {
              stripePaymentId: `admin-comp-${created.id}`,
              amount: 0,
              status: StripePaymentStatus.SUCCEEDED,
              payerEmail: normaliseEmail(created.email),
              participants: {
                connect: [{ id: created.id }]
              }
            }
          });
          return created;
        }
      );
      await revalidatePages(awayGamePaths([eventId]));

      const participantWithRelations = await ctx.prisma.participant.findUniqueOrThrow({
        where: { id: participant.id },
        include: {
          event: true,
          bus: true
        }
      });

      await sendEventConfirmationEmail(participantWithRelations);
    }),
  getAvailableMemberships: adminProcedure.query(async ({ ctx }) => {
    const today = new Date();
    return ctx.prisma.membership.findMany({
      where: {
        type: MembershipType.HONORARY,
        endDate: { gt: today },
        startDate: { lte: today }
      },
      select: {
        id: true,
        name: true,
        type: true,
        price: true,
        imageUrl: true
      },
      orderBy: {
        endDate: "desc"
      }
    });
  }),
  addMember: adminProcedure
    .input(adminAddMemberSchema)
    .mutation(async ({ input, ctx }) => {
      const membership = await ctx.prisma.membership.findUnique({
        where: { id: input.membershipId }
      });

      if (!membership) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Medlemskap hittades inte"
        });
      }

      if (membership.type !== MembershipType.HONORARY) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Bara hedersmedlemskap kan läggas till här"
        });
      }

      if (!isMembershipOnSale(membership)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Medlemskapet går inte att lägga till just nu"
        });
      }

      const member = await findOrCreateMember({
        ...input,
        membershipType: membership.type,
        acceptedTerms: true
      });

      if (member.memberships.some((x) => x.id === membership.id)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Har redan detta medlemskap"
        });
      }

      await ctx.prisma.$transaction(async (tx) => {
        await tx.stripePayment.create({
          data: {
            stripePaymentId: `admin-comp-${member.id}`,
            amount: 0,
            status: StripePaymentStatus.SUCCEEDED,
            membershipId: membership.id,
            members: { connect: { id: member.id } }
          }
        });

        await tx.membership.update({
          where: { id: membership.id },
          data: { members: { connect: { id: member.id } } }
        });
      });

      await sendMemberConfirmationEmail(member, membership);
    })
});
