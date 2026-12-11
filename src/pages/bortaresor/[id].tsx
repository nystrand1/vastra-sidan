import { isAfter } from "date-fns";
import { type GetStaticPropsContext } from "next";
import Head from "next/head";
import { useRouter } from "next/router";
import Accordion from "~/components/atoms/Accordion/Accordion";
import { awayGameRules } from "~/components/atoms/Accordion/accordionContent";
import { NonRefundableNotice } from "~/components/atoms/NonRefundableNotice/NonRefundableNotice";
import { AwayGameForm } from "~/components/common/AwayGameForm/AwayGameForm";
import { api } from "~/utils/api";
import { createSSRHelper } from "~/utils/createSSRHelper";
import { formatSwedishTime } from "~/utils/formatSwedishTime";
import { getTransportLabels, isTrainEvent } from "~/utils/transport";


export const BusPage = () => {
  const { id } = useRouter().query;
  const { data: game, isLoading: isLoadingGame } = api.public.getAwayGame.useQuery({ id: id as string });

  if (!game || isLoadingGame) return null;

  const gameExpired = isAfter(new Date(), game.date);
  const isTrain = isTrainEvent(game);
  const transport = getTransportLabels(isTrain);

  return (
    <>
      <Head>
        <title>{game.name} | Västra Sidan</title>
        <meta name="description" key="description" content={game.description} />
      </Head>
      <div className="flex flex-col items-center justify-center gap-6">
        <h1 className="text-center text-4xl md:text-5xl font-extrabold tracking-tight text-white sm:text-5xl">
          {game.name}
        </h1>
        <p className="text-3xl">
          {transport.departs} {formatSwedishTime(game.date, "HH:mm")}
        </p>
        {!game.refundable && (
          <NonRefundableNotice className="max-w-lg" />
        )}
        <div className="w-full max-w-lg space-y-6">
          <Accordion
            items={[
              // The rules are written for the bus trips
              ...(isTrain ? [] : [awayGameRules]),
              {
                title: transport.info,
                content: game.description
              },
              {
                title: 'Priser',
                content: (
                  <div className="space-y-1">
                    <p className="text-sm">Pris vuxen medlem: {game.memberPrice} kr</p>
                    <p className="text-sm">Pris vuxen icke medlem: {game.defaultPrice} kr</p>
                    <p className="text-sm">Pris ungdom medlem: {game.youthMemberPrice} kr</p>
                    <p className="text-sm">Pris ungdom icke medlem: {game.youthPrice} kr</p>
                  </div>
                )
              }
            ]}
            className="w-full space-y-6"
            itemClassName="md:w-full"
            />
          {!gameExpired && game.cancelledAt && (
            <div className="rounded-xl bg-slate-800 p-4 text-white">
              <p className="text-xl font-semibold">Resan är inställd</p>
              {game.cancelReason && <p>{game.cancelReason}</p>}
              <p>Alla som har betalat får tillbaka hela beloppet.</p>
            </div>
          )}
          {!gameExpired && !game.cancelledAt && (
            <AwayGameForm />
          )}
          {gameExpired && (
            <p className="text-white text-lg">{transport.departed}</p>
          )}

        </div>
      </div>
    </>
  )
};

export default BusPage;

export const getStaticPaths = () => {
  return {
    paths: [],
    fallback: "blocking"
  };
};

export const getStaticProps = async (props: GetStaticPropsContext) => {
  const id = props.params?.id as string;
  if (!id) {
    return { notFound: true };
  }
  const ssrHelper = createSSRHelper();
  const game = await ssrHelper.public.getAwayGame.fetch({ id });
  if (!game) {
    return { notFound: true };
  }
  return {
    props: {
      trpcState: ssrHelper.dehydrate(),
    },
    revalidate: 3600
  };
};