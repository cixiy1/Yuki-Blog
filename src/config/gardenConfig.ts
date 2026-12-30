import type { Maturity } from "@/lib/garden";

/** Editorial stage suggestions for older entries. Explicit frontmatter wins.
 * This does not alter article text or claim that the author endorsed a status. */
export const gardenStages: Record<string, Maturity> = {
	"ctm-neuron-atlas": "growing",
	"ctm-after-the-conversation": "seed",
	"ctm-training-order": "mature",
	"ctm-head-learning": "mature",
	"ctm-autonomous-dynamics": "growing",
	"go2-jetson-local-vlm": "growing",
	"go2-vla-structure-and-inference-bottleneck": "growing",
	"go2-modular-embodied-agent": "growing",
	"freshman-orientation-schedule": "archived",
};
