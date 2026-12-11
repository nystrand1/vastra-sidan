import { MembershipType } from "~/generated/prisma/client";
import { subHours } from "date-fns";
import { z } from "zod";
import {
  createTRPCRouter,
  membershipProcedure,
  publicProcedure
} from "~/server/api/trpc";
import { toUTCDate } from "~/server/utils/helpers";
import { busesWithBookedSeats } from "~/server/utils/busCapacity";
import { getStartPage } from "~/server/utils/public/getStartPage";
import { getSeasonOverview } from "~/server/utils/seasonOverview";
import { getTicketOverview } from "~/server/utils/ticketOverview";
import { isBusCancelled } from "~/server/utils/tripCancellation/isCancelled";

export const publicRouter = createTRPCRouter({
  getAwayGames: publicProcedure.query(async ({ ctx }) => {
    const res = await ctx.prisma.vastraEvent.findMany({
      include: busesWithBookedSeats(),
      where: {
        date: {
          gte: subHours(new Date(), 8)
        },
        active: true
      },
      orderBy: {
        date: "asc"
      }
    });
    const eventWithParticiantCount = res.map((event) => {
      // A cancelled bus neither offers seats nor counts its (refunded) travellers
      const running = event.buses.filter((bus) => !bus.cancelledAt);
      return {
        ...event,
        maxSeats: running.reduce((acc, bus) => acc + bus.seats, 0),
        bookedSeats: running.reduce((acc, bus) => acc + bus._count.passengers, 0)
      };
    });

    return eventWithParticiantCount;
  }),
  getAwayGame: publicProcedure
    .input(z.object({ id: z.string() }))
    .query(async ({ ctx, input }) => {
      const res = await ctx.prisma.vastraEvent.findUnique({
        where: {
          id: input.id,
          active: true
        },
        include: busesWithBookedSeats()
      });

      if (!res) {
        return null;
      }
      return {
        ...res,
        buses: res.buses
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((bus) => {
            const cancelled = isBusCancelled(bus, res);
            return {
              ...bus,
              cancelled,
              availableSeats: cancelled ? 0 : bus.seats - bus._count.passengers
            };
          })
      };
    }),
  getAvailableMemberships: membershipProcedure.query(async ({ ctx }) => {
    const res = await ctx.prisma.membership.findMany({
      where: {
        endDate: {
          gt: new Date()
        },
        startDate: {
          lte: new Date()
        }
      },
      select: {
        type: true,
        id: true,
        imageUrl: true,
        price: true,
        name: true,
        endDate: true
      },
      orderBy: {
        endDate: "desc"
      }
    });
    return {
      regular: res.find((m) => m.type === MembershipType.REGULAR),
      family: res.find((m) => m.type === MembershipType.FAMILY),
      youth: res.find((m) => m.type === MembershipType.YOUTH)
    };
  }),
  getStartPage: publicProcedure.query(async () => {
    const startPage = await getStartPage();
    return startPage;
  }),
  getHomeGames: publicProcedure.query(async ({ ctx }) => {
    const res = await ctx.prisma.fotballGame.findMany({
      select: {
        date: true,
        id: true,
        awayTeam: true,
        homeTeam: true
      },
      orderBy: {
        date: "desc"
      }
    });

    return res.map((game) => ({
      ...game,
      date: toUTCDate(game.date)
    }));
  }),
  getTicketStatistics: publicProcedure
    .input(z.object({ gameId: z.string() }))
    .query(async ({ input, ctx }) => {
      const res = await ctx.prisma.ticketSalesRecord.findMany({
        where: {
          fotballGameId: input.gameId
        },
        orderBy: {
          createdAt: "asc"
        },
        select: {
          ticketsSold: true,
          createdAt: true
        }
      });

      return res.map((record) => ({
        ticketsSold: record.ticketsSold,
        createdAt: toUTCDate(record.createdAt)
      }));
    }),
  /** A game's ticket sales against the previous league game and the season average. */
  getSeasonOverview: publicProcedure
    .input(z.object({ season: z.number().int() }))
    .query(({ input, ctx }) => getSeasonOverview(ctx.prisma, input.season)),
  getTicketOverview: publicProcedure
    .input(z.object({ gameId: z.string() }))
    .query(({ input, ctx }) => getTicketOverview(ctx.prisma, input.gameId))
});
