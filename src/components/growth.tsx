import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect } from "react";

/**
 * Seed → roots → sapling → fruiting tree, drawn in 2D SVG. Plays while the
 * app switches from Farmer to Seller mode, then calls `onDone`.
 */
const ROOTS = [
  "M200 352 C198 380 188 402 176 430 C168 450 160 470 150 492",
  "M200 352 C204 384 214 410 228 436 C238 456 246 478 258 500",
  "M200 352 C200 392 202 430 200 470 C199 492 200 512 202 530",
  "M188 410 C170 418 150 426 128 440",
  "M214 420 C232 430 252 436 274 448",
  "M200 450 C186 462 176 474 168 492",
  "M201 470 C214 482 222 494 228 510",
];
const LEAVES = [
  { x: 200, y: 300, r: -38 }, { x: 200, y: 300, r: 218 },
  { x: 200, y: 262, r: -30 }, { x: 200, y: 262, r: 210 },
];
const CANOPY = [
  { cx: 200, cy: 150, r: 58, fill: "#2f7d4a" }, { cx: 150, cy: 182, r: 44, fill: "#3a8f55" },
  { cx: 252, cy: 180, r: 46, fill: "#3a8f55" }, { cx: 176, cy: 118, r: 40, fill: "#4aa364" }, { cx: 228, cy: 116, r: 40, fill: "#4aa364" },
];
const FRUIT = [{ cx: 160, cy: 170 }, { cx: 238, cy: 150 }, { cx: 205, cy: 196 }, { cx: 182, cy: 132 }, { cx: 262, cy: 192 }, { cx: 140, cy: 196 }];

export function GrowthTransition({ show, title, subtitle, onDone }: { show: boolean; title: string; subtitle: string; onDone: () => void }) {
  const reduce = useReducedMotion();
  const total = reduce ? 0.7 : 3.9;
  useEffect(() => {
    if (!show) return;
    const timer = window.setTimeout(onDone, total * 1000);
    return () => window.clearTimeout(timer);
  }, [show, total, onDone]);

  const at = (seconds: number) => (reduce ? 0 : seconds);
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="fixed inset-0 z-[90] flex flex-col items-center justify-center overflow-hidden bg-[#0b1410]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.35 } }}
          role="status"
          aria-live="polite"
          aria-label={title}
        >
          <svg viewBox="0 0 400 560" className="h-[72dvh] max-h-[620px] w-auto" aria-hidden>
            <defs>
              <linearGradient id="g-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0f2a1f" /><stop offset="1" stopColor="#163a29" /></linearGradient>
              <linearGradient id="g-soil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5b3a22" /><stop offset="1" stopColor="#2a1a0f" /></linearGradient>
              <radialGradient id="g-sun"><stop offset="0" stopColor="#ffd27a" /><stop offset="1" stopColor="#ffd27a" stopOpacity="0" /></radialGradient>
            </defs>
            <rect width="400" height="352" fill="url(#g-sky)" />
            <motion.circle cx="320" cy="80" r="70" fill="url(#g-sun)" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 0.8, scale: 1 }} transition={{ delay: at(1.6), duration: 1.4 }} />
            <rect y="350" width="400" height="210" fill="url(#g-soil)" />
            {/* Soil specks */}
            {Array.from({ length: 26 }, (_, index) => (
              <circle key={index} cx={(index * 97) % 400} cy={372 + ((index * 53) % 180)} r={1.5 + (index % 3)} fill="#7a5233" opacity="0.5" />
            ))}
            <rect y="346" width="400" height="8" fill="#3f7a45" />

            {/* Seed drops and splits */}
            <motion.ellipse cx="200" rx="9" ry="6" fill="#c8954f" initial={{ cy: -20 }} animate={{ cy: 352, opacity: [1, 1, 0] }} transition={{ cy: { duration: at(0.6), ease: "easeIn" }, opacity: { delay: at(0.9), duration: at(0.3), times: [0, 0.5, 1] } }} />

            {/* Roots */}
            {ROOTS.map((d, index) => (
              <motion.path key={d} d={d} fill="none" stroke="#d9b98a" strokeWidth={index < 3 ? 3.2 : 2} strokeLinecap="round" initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ delay: at(0.75 + index * 0.12), duration: at(0.9), ease: "easeOut" }} />
            ))}

            {/* Stem / trunk */}
            <motion.path d="M200 352 C199 320 201 290 200 250 C199 220 200 200 200 172" fill="none" stroke="#6b4a2b" strokeLinecap="round" initial={{ pathLength: 0, strokeWidth: 4 }} animate={{ pathLength: 1, strokeWidth: [4, 4, 14] }} transition={{ pathLength: { delay: at(1.1), duration: at(0.9) }, strokeWidth: { delay: at(1.1), duration: at(1.9), times: [0, 0.5, 1] } }} />
            <motion.path d="M200 232 C186 214 168 204 150 196" fill="none" stroke="#6b4a2b" strokeWidth="6" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: at(2.1), duration: at(0.5) }} />
            <motion.path d="M200 220 C214 204 232 196 250 190" fill="none" stroke="#6b4a2b" strokeWidth="6" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: at(2.15), duration: at(0.5) }} />

            {/* First leaves */}
            {LEAVES.map((leaf, index) => (
              // Position lives on the group; the path only scales, so the animation can't overwrite the placement.
              <g key={index} transform={`translate(${leaf.x} ${leaf.y}) rotate(${leaf.r})`}>
                <motion.path d="M0 0 C10 -16 32 -18 44 -4 C30 8 12 10 0 0Z" fill="#5cbf74" initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1, 1, 0.6], opacity: [0, 1, 1, 0] }} transition={{ delay: at(1.5 + index * 0.12), duration: at(1.6), times: [0, 0.35, 0.75, 1] }} style={{ transformOrigin: "0px 0px" }} />
              </g>
            ))}

            {/* Canopy */}
            {CANOPY.map((circle, index) => (
              <motion.circle key={index} cx={circle.cx} cy={circle.cy} r={circle.r} fill={circle.fill} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: at(2.3 + index * 0.08), type: "spring", stiffness: 140, damping: 12 }} style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }} />
            ))}

            {/* Fruit — the harvest that goes to market */}
            {FRUIT.map((fruit, index) => (
              <motion.circle key={index} cx={fruit.cx} cy={fruit.cy} r="8" fill="#ec7b5c" stroke="#ffd2c2" strokeWidth="1.5" initial={{ scale: 0 }} animate={{ scale: [0, 1.3, 1] }} transition={{ delay: at(2.85 + index * 0.07), duration: at(0.35) }} style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }} />
            ))}

            {/* ₹ coins rising: produce turning into income */}
            {[150, 200, 250].map((x, index) => (
              <motion.g key={x} initial={{ y: 0, opacity: 0 }} animate={{ y: -90, opacity: [0, 1, 0] }} transition={{ delay: at(3.1 + index * 0.12), duration: at(0.9) }}>
                <circle cx={x} cy="100" r="11" fill="#f2c14e" stroke="#b8862b" strokeWidth="2" />
                <text x={x} y="105" textAnchor="middle" fontSize="13" fontWeight="800" fill="#7a5418">₹</text>
              </motion.g>
            ))}
          </svg>
          <motion.div className="mt-2 px-6 text-center text-[#eef5f0]" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: at(2.6), duration: 0.5 }}>
            <p className="text-2xl font-extrabold tracking-tight">{title}</p>
            <p className="mt-1 text-sm text-[#eef5f0]/70">{subtitle}</p>
          </motion.div>
          <button className="absolute right-4 top-4 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-white/80" onClick={onDone}>Skip</button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
