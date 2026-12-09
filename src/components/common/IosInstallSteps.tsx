import { Compass, Ellipsis, Share, SquarePlus } from "lucide-react";
import Image from "next/image";
import { type ReactNode } from "react";
import { isInAppBrowser } from "~/utils/pushClient";

const Step = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <li className="flex items-start gap-3">
    <span
      aria-hidden
      className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/10 text-white"
    >
      {icon}
    </span>
    <span className="pt-1.5">{children}</span>
  </li>
);

/**
 * How to get notifications on an iPhone, where they only work in the app on the home screen. In a social app's
 * built-in browser, which can't do that, it says to open the page in Safari first. Only render it in the browser.
 */
export const IosInstallSteps = () => {
  if (isInAppBrowser()) {
    return (
      <div className="space-y-3">
        <p>Du har öppnat sidan inne i en app. För att få notiser på iPhone behöver du öppna den i Safari:</p>
        <ol className="space-y-3">
          <Step icon={<Ellipsis className="h-5 w-5" />}>
            Tryck på <strong>···</strong> eller dela-knappen i appen
          </Step>
          <Step icon={<Compass className="h-5 w-5" />}>
            Välj <strong>Öppna i Safari</strong> (ibland heter det Öppna i webbläsare) och kom tillbaka hit
          </Step>
        </ol>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p>På iPhone kommer notiserna till appen på hemskärmen. Lägg till den så här:</p>
      <ol className="space-y-3">
        <Step icon={<Share className="h-5 w-5" />}>
          Tryck på <strong>Dela</strong>. Ser du den inte, tryck först på <strong>···</strong> bredvid adressfältet.
        </Step>
        <Step icon={<SquarePlus className="h-5 w-5" />}>
          Välj <strong>Lägg till på hemskärmen</strong> (längre ner i listan) och tryck på <strong>Lägg till</strong>
        </Step>
        <Step icon={<Image src="/favicon/apple-icon-180x180.png" alt="" width={36} height={36} />}>
          Öppna <strong>Västra Sidan</strong> från hemskärmen och slå på notiser
        </Step>
      </ol>
    </div>
  );
};
