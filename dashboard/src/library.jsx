import { ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import GlassFolder from "@/components/ui/glass-folder-cards";
import { LIBRARY } from "./library.js";

const IMAGES = import.meta.glob("./library-images/*.webp", { eager: true, import: "default" });
const picture = (id, kind) => IMAGES[`./library-images/${id}-${kind}.webp`];

export function LibraryView({ theme }) {
  return (
    <>
      <p className="max-w-prose text-sm text-muted-foreground">
        Design sites to borrow from. Open a folder and pick a page, or use the list under it.
      </p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-4">
        {LIBRARY.map((folder, i) => (
          <Card key={folder.id} role="group" aria-label={folder.label} className="min-w-0">
            <div className="flex justify-center overflow-hidden px-4 pt-16 pb-6">
              <GlassFolder
                label={folder.label}
                tone={theme}
                width={256}
                appearDelay={i * 120}
                files={folder.links.map((l) => ({
                  name: l.name,
                  href: l.href,
                  image: picture(l.id, "cover"),
                  logo: picture(l.id, "logo"),
                }))}
              />
            </div>
            <CardContent className="px-3 pb-3 sm:px-3 sm:pb-3">
              <ul>
                {folder.links.map((l) => (
                  <li key={l.id}>
                    <a
                      href={l.href}
                      target="_blank"
                      rel="noreferrer"
                      className="group flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <img
                        src={picture(l.id, "logo")}
                        alt=""
                        width="32"
                        height="32"
                        className="size-8 shrink-0 rounded-md border border-border bg-white"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground">{l.name}</span>
                        <span className="block text-xs text-muted-foreground">{l.note}</span>
                      </span>
                      <span className="sr-only">(opens in a new tab)</span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
