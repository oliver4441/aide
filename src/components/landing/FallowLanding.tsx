"use client";

import { useEffect, useRef, useState } from "react";

// -- Design constants --
const PALETTE = {
  cream: "#e7e2d8",
  ink: "#171717",
  hotRed: "#ef493c",
  deepRed: "#b92725",
  offWhite: "#fffdf8",
  darkLoam: "#241a12",
} as const;

const EASE = "cubic-bezier(.22,1,.36,1)";
const CINEMATIC = ".65,0,.35,1";

// -- Font tokens --
const FONT_ANTON = "'Anton', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const FONT_INTER = "'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const FONT_MARTIAN_MONO = "'Martian Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

// -- Stage heights (260-420svh) --
const STAGE_HEIGHTS = [260, 300, 350, 380, 420] as const;

// -- Per-atom motion constants --
const WORD_STAGER_MS = 38;
const IO_THRESHOLD = 0.12;

// -- FallowLanding component --
export default function FallowLanding() {
  // Scroll progress state
  const scrollRef = useRef<number>(0);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState(0);

  // Update progress on scroll
  useEffect(() => {
    const handler = () => {
      const docEl = document.documentElement;
      const scrollTop = (docEl.scrollTop || document.body.scrollTop || 0);
      const maxScroll = docEl.scrollHeight - window.innerHeight;
      const prog = Math.min(Math.max(scrollTop / (maxScroll || 1), 0), 1);
      setProgress(prog);

      // Determine stage based on progress
      const totalStages = STAGE_HEIGHTS.length;
      const stageWidth = 1 / (totalStages - 1);
      let newStage = 0;
      for (let i = 0; i < totalStages - 1; i++) {
        if (prog >= i * stageWidth && prog < (i + 1) * stageWidth) {
          newStage = i;
          break;
        }
      }
      if (prog >= (totalStages - 1) * stageWidth) newStage = totalStages - 1;
      setStage(newStage);
    };

    handler();
    window.addEventListener("scroll", handler, { passive: true });
    return () => window.removeEventListener("scroll", handler);
  }, []);

  return (
    <section
      style={{
        height: "100vh",
        overflowY: "scroll",
        scrollSnapType: "y mandatory",
        scrollBehavior: "smooth",
        overscrollBehavior: "y contain",
      }}
    >
      <style>{`
        :root {
          --cream: ${PALETTE.cream};
          --ink: ${PALETTE.ink};
          --hot-red: ${PALETTE.hotRed};
          --deep-red: ${PALETTE.deepRed};
          --off-white: ${PALETTE.offWhite};
          --dark-loam: ${PALETTE.darkLoam};
          --font-display: ${FONT_ANTON};
          --font-body: ${FONT_INTER};
          --font-mono: ${FONT_MARTIAN_MONO};
          --ease-general: ${EASE};
          --ease-cinematic: ${CINEMATIC};
          --hairline: rgba(23,23,23,.16);
          --hairline-muted: rgba(23,23,23,.08);
          --red-primary: ${PALETTE.hotRed};
          --red-accent: ${PALETTE.deepRed};
        }
      `}</style>

      {/* ===== Stage 1: Hero (260svh) ===== */}
      <div
        data-stage="hero"
        style={{
          height: `${STAGE_HEIGHTS[0]}svh`,
          position: "relative",
          scrollSnapAlign: "start",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          background: PALETTE.cream,
          color: PALETTE.ink,
        }}
      >
        {/* Tilled soil canvas */}
        <canvas
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            background: "transparent",
          }}
        />
        {/* Poster lockup with 3 CSS var animations */}
        <div
          style={{
            textAlign: "center",
            maxWidth: 640,
            padding: "0 clamp(1rem, 5vw, 2rem)",
          }}
        >
          <h1
            style={{
              fontFamily: FONT_ANTON,
              fontSize: "clamp(32px, 10vw, 180px)",
              letterSpacing: "-.02em",
              lineHeight: 0.86,
              color: PALETTE.deepRed,
              marginBottom: ".25rem",
              transform: "translateY(var(--hero-type-y, 0)) scale(var(--hero-type-scale, 1))",
              opacity: "var(--hero-type-alpha, 1)" as unknown as number,
              transition: `transform ${EASE} var(--hero-type-y-ease, ${EASE}) var(--hero-type-scale-ease, ${EASE}) var(--hero-type-alpha-ease, ${EASE})`,
              willChange: "transform, opacity",
            }}
          >
            AIDE
          </h1>
          <p
            style={{
              fontFamily: FONT_INTER,
              fontSize: "clamp(16px, 4vw, 24px)",
              color: PALETTE.ink,
              opacity: 0.8,
              margin: "0",
            }}
          >
            Offline-first business management
          </p>
        </div>
        {/* Tilled soil canvas with drifting red strokes */}
        <canvas
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            background: "transparent",
          }}
        />
      </div>

      {/* ===== Stage 2: Manifesto (300svh) ===== */}
      <div
        data-stage="manifesto"
        style={{
          height: `${STAGE_HEIGHTS[1]}svh`,
          position: "relative",
          scrollSnapAlign: "start",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
          background: PALETTE.offWhite,
          color: PALETTE.ink,
        }}
      >
        <div
          style={{
            position: "relative",
            width: 600,
            maxWidth: "90vw",
            padding: "0 clamp(1rem, 5vw, 2rem)",
          }}
        >
          <span
            style={{
              display: "inline-block",
              transform: "scale(var(--manifesto-scale, 1))",
              transition: `transform ${EASE} var(--manifesto-scale-ease, ${EASE})`,
              willChange: "transform",
            }}
          >
            <span>
              The soil remembers what you sow. plant with intention.
            </span>
          </span>
        </div>
      </div>

      {/* ===== Stage 3: Card Rail (350svh) ===== */}
      <div
        data-stage="card-rail"
        style={{
          height: `${STAGE_HEIGHTS[2]}svh`,
          position: "relative",
          scrollSnapAlign: "start",
          overflow: "hidden",
          background: PALETTE.cream,
          color: PALETTE.ink,
        }}
      >
        {/* Progress meter */}
        <div
          style={{
            position: "absolute",
            bottom: "clamp(1rem, 2vh, 2rem)",
            left: "clamp(1rem, 5vw, 2rem)",
            right: "clamp(1rem, 5vw, 2rem)",
            height: "0.08rem",
            background: "rgba(23,23,23,.16)",
            borderRadius: 0,
            width: "calc(100% - 4rem)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              height: "100%",
              width: "calc(var(--rail-progress, 0) * var(--rail-overflow, 100%))",
              background: PALETTE.hotRed,
              transition: `width ${EASE}`,
              willChange: "width",
            }}
          />
        </div>

        {/* Product cards */}
        <div
          style={{
            position: "relative",
            height: "100%",
            overflow: "visible",
            padding: "0 clamp(1rem, 5vw, 2rem)",
          }}
        >
          {/* Card 1 */}
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              transition: `transform ${EASE} var(--card-d, 0ms)`,
              willChange: "transform",
              transform: "translateX(calc(-1 * var(--rail-progress, 0) * var(--rail-overflow, 0)))",
            }}
            data-card="1"
          >
            <span style={{ fontFamily: FONT_MARTIAN_MONO, fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: ".06em", color: PALETTE.deepRed }}>SKU1234</span>
            <h3 style={{ fontFamily: FONT_ANTON, fontSize: "0.8rem", letterSpacing: "-.02em", margin: ".2rem 0 0" }}>Product Name</h3>
            <p style={{ fontFamily: FONT_INTER, fontSize: "0.7rem", color: PALETTE.ink, opacity: 0.6 }}>$45.00</p>
          </div>
        </div>
      </div>

      {/* ===== Stage 4: Artifact (380svh) ===== */}
      <div
        data-stage="artifact"
        style={{
          height: `${STAGE_HEIGHTS[3]}svh`,
          position: "relative",
          scrollSnapAlign: "start",
          overflow: "hidden",
          background: PALETTE.offWhite,
          color: PALETTE.ink,
        }}
      >
        <div
          style={{
            position: "relative",
            height: "80%",
            margin: "auto",
            transition: `opacity ${EASE} var(--packet-fade-ease, ${EASE}), transform ${EASE} var(--packet-scale-ease, ${EASE})`,
            opacity: "var(--packet-opacity, 0)" as unknown as number,
            transform: "scale(var(--packet-scale, 1))",
            willChange: "opacity, transform",
          }}
        >
          {/* Dashed 2px ink perforation */}
          <div
            style={{
              position: "absolute",
              bottom: 0,
              left: 0,
              right: 0,
              height: 2,
              background: `repeating-linear-gradient(to right, ${PALETTE.ink}, ${PALETTE.ink} 2px, ${PALETTE.cream} 2px, ${PALETTE.cream} 4px)`,
              borderTop: `2px dashed rgba(23,23,23,.16)`,
              margin: "clamp(1rem, 3vh, 1.5rem) 0 0",
            }}
          />
          <div
            style={{
              position: "relative",
              padding: "0 clamp(1rem, 5vw, 2rem)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: ".5rem",
            }}
          >
            <div style={{ opacity: "var(--lot-opacity, 0)" as unknown as number, transition: `opacity ${EASE}` }}>
              Lot #2024-047
            </div>
            <div style={{ opacity: "var(--germ-opacity, 0)" as unknown as number, transition: `opacity ${EASE} var(--germ-ease, ${EASE})` }}>
              Germination: 87%
            </div>
            <div style={{ opacity: "var(--sow-opacity, 0)" as unknown as number, transition: `opacity ${EASE} var(--sow-ease, ${EASE})` }}>
              Sowing window: Spring
            </div>
          </div>
        </div>
      </div>

      {/* ===== Stage 5: Season band (420svh) ===== */}
      <div
        data-stage="season"
        style={{
          height: `${STAGE_HEIGHTS[4]}svh`,
          position: "relative",
          scrollSnapAlign: "start",
          overflow: "hidden",
          background: PALETTE.darkLoam,
          color: PALETTE.offWhite,
        }}
      >
        <div
          style={{
            position: "relative",
            height: "100%",
            overflow: "visible",
            padding: "0 clamp(1rem, 5vw, 2rem)",
          }}
        >
          {/* Parallax plate */}
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              background: `linear-gradient(${PALETTE.hotRed} 1px, transparent 1px), linear-gradient(90deg, ${PALETTE.hotRed} 1px, transparent 1px)`,
              backgroundSize: "20px 20px",
              opacity: 0.08,
              pointerEvents: "none",
              transition: `transform ${EASE} var(--plate-trans-ease, ${EASE})`,
              transform: "translateY(calc(var(--progress * 100))) scale(var(--progress-scale, 1))",
              willChange: "transform",
            }}
          />

          <div
            style={{
              position: "relative",
              height: "100%",
              padding: "clamp(1rem, 3vh, 2rem) 0",
            }}
          >
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                overflow: "hidden",
              }}
            >
              <h2 style={{ fontFamily: FONT_ANTON, fontSize: "1.5rem", letterSpacing: "-.045em", marginBottom: ".5rem" }}>Spring Planting</h2>
              <p style={{ fontFamily: FONT_INTER, fontSize: "1rem", opacity: 0.8 }}>
                The season turns toward growth. Time to sow what matters.
              </p>
            </div>
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                overflow: "hidden",
              }}
            >
              <h2 style={{ fontFamily: FONT_ANTON, fontSize: "1.5rem", letterSpacing: "-.045em", marginBottom: ".5rem" }}>Summer Tending</h2>
              <p style={{ fontFamily: FONT_INTER, fontSize: "1rem", opacity: 0.8 }}>
                Heat and harvest. Nurture what has grown.
              </p>
            </div>
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                overflow: "hidden",
              }}
            >
              <h2 style={{ fontFamily: FONT_ANTON, fontSize: "1.5rem", letterSpacing: "-.045em", marginBottom: ".5rem" }}>Autumn Harvest</h2>
              <p style={{ fontFamily: FONT_INTER, fontSize: "1rem", opacity: 0.8 }}>
                Gather what has been grown. Prepare for rest.
              </p>
            </div>
          </div>
        </div>

        {/* Price table (KES) */}
        <div
          style={{
            margin: "clamp(1rem, 3vh, 2rem) auto 0",
            maxWidth: 640,
            padding: "0 clamp(1rem, 5vw, 2rem)",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: ".5rem",
              fontFamily: FONT_MARTIAN_MONO,
              fontSize: "0.75rem",
              textTransform: "uppercase",
              letterSpacing: ".06em",
              color: PALETTE.deepRed,
            }}
          >
            <div>Revenue this season</div>
            <div>KES 128,400</div>
            <div>Units sold</div>
            <div>2,437</div>
            <div>Average order</div>
            <div>KES 52.70</div>
          </div>
        </div>
      </div>

      {/* FAQ Section */}
      <section
        style={{
          padding: "clamp(2rem, 5vw, 4rem) clamp(1rem, 5vw, 2rem)",
          maxWidth: 720,
          margin: "auto",
        }}
      >
        <h2 style={{ fontFamily: FONT_ANTON, fontSize: "1.5rem", letterSpacing: "-.045em", marginBottom: "1.5rem" }}>Frequently Asked</h2>
        <dl>
          <div>
            <dt style={{ fontFamily: FONT_ANTON, fontSize: "1rem", letterSpacing: "-.02em", marginBottom: ".25rem" }}>Does Aide work offline?</dt>
            <dd style={{ fontFamily: FONT_INTER, fontSize: "0.9rem", opacity: 0.8, lineHeight: 1.5 }}>
              Yes. All data persists in IndexedDB. Sales, inventory, and receipts function without internet.
            </dd>
          </div>
          <div>
            <dt style={{ fontFamily: FONT_ANTON, fontSize: "1rem", letterSpacing: "-.02em", marginBottom: ".25rem" }}>What is the tax rate?</dt>
            <dd style={{ fontFamily: FONT_INTER, fontSize: "0.9rem", opacity: 0.8, lineHeight: 1.5 }}>
              Standard rate is 16% VAT-inclusive. Configurable per business in Settings.
            </dd>
          </div>
        </dl>
      </section>

      {/* Dark footer */}
      <footer
        style={{
          margin: "clamp(1rem, 3vh, 2rem) auto 0",
          padding: "clamp(1rem, 3vh, 2rem) 0 0",
          maxWidth: 720,
          borderTop: `1px solid rgba(23,23,23,.16)`,
          background: PALETTE.darkLoam,
          color: PALETTE.offWhite,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "0 clamp(1rem, 5vw, 2rem)",
            fontFamily: FONT_INTER,
            fontSize: "0.75rem",
            opacity: 0.7,
          }}
        >
          <span>2026 Aide. All rights reserved.</span>
          <span>Built for offline-first business management</span>
        </div>
      </footer>
    </section>
  );
}
