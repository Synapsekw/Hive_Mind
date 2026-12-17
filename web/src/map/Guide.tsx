import { Mark } from "../brand/Mark";
import { useWalkthrough } from "../shell/Shell";
import { useAccount } from "../shell/AccountContext";
import { useEntryDialog } from "../shell/useEntryDialog";
import s from "./Guide.module.css";

const destinations = [
  {
    name: "Approved library",
    hint: "Latest versions for you and your AI",
    href: "/gallery?approved=1",
    icon: "M2 6V4a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6Zm5 5 2 2 4-4",
  },
  {
    name: "Shared with me",
    hint: "Team notes in Vault",
    href: "/vault?tab=shared",
    icon: "M3 10 12 5M3 10l9 5M5 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM16 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm0 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z",
  },
  {
    name: "New note",
    hint: "Write privately in Vault",
    href: "/vault?new=1",
    icon: "M10 3H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6M8 12l.5-3 7-7 2.5 2.5-7 7L8 12Z",
  },
  {
    name: "Connect AI",
    hint: "Optional · Claude or ChatGPT",
    href: "/settings?tab=agents&connect=1",
    icon: "M8 3c0 4.4 1.6 7 6 7-4.4 0-6 2.6-6 7 0-4.4-1.6-7-6-7 4.4 0 6-2.6 6-7Zm7-2v5m-2.5-2.5h5",
  },
];

export function Guide({ onSearch }: { onSearch: () => void }) {
  const { button, dialog } = useEntryDialog("welcome");
  const account = useAccount();
  const walkthrough = useWalkthrough();
  const close = () => dialog.current?.close();
  return (
    <>
      <button
        type="button"
        ref={button}
        aria-haspopup="dialog"
        className={s.guide}
        onClick={() => dialog.current?.showModal()}
      >
        Guide
      </button>
      <dialog ref={dialog} aria-labelledby="hv-welcome" className={s.panel}>
        <header>
          <Mark size={25} />
          <span>Hive Mind</span>
        </header>
        <h1 id="hv-welcome">Welcome to {account?.hive || "your hive"}</h1>
        <p>
          Find what your team has shared or start a private note of your own.
        </p>
        <button
          type="button"
          className={s.search}
          onClick={() => {
            close();
            onSearch();
          }}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <circle cx="8.5" cy="8.5" r="6.4" />
            <path d="M13.5 13.5 18 18" />
          </svg>
          Search notes and files
        </button>
        {destinations.map(({ href, name, hint, icon }) => (
          <a key={href} href={walkthrough ? "/dev" + href + "&live=1" : href}>
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d={icon} />
            </svg>
            <span>
              {name}
              <small>{hint}</small>
            </span>
            <svg aria-hidden="true" viewBox="0 0 20 20">
              <path d="m8 5 5 5-5 5" />
            </svg>
          </a>
        ))}
        <button type="button" className={s.explore} onClick={close}>
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <circle cx="10" cy="10" r="8" />
            <circle cx="10" cy="10" r="4.3" strokeDasharray="8 4" />
          </svg>
          Explore the map
        </button>
        <button
          type="button"
          className={s.close}
          aria-label="Close guide"
          onClick={close}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <path d="m5 5 10 10M5 15 15 5" />
          </svg>
        </button>
      </dialog>
    </>
  );
}
