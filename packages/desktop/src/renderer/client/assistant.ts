import { MODEL_TIERS, type ModelReadinessStatus } from "@cocoon/shared";

/** Under it the engine refuses to start. A computer sold with 8 GB says a little less: its own parts keep some. */
export const LEAST_GB = MODEL_TIERS.small.targetRamGb;
export const isWeak = ({ totalRamGb }: Pick<ModelReadinessStatus, "totalRamGb">) => totalRamGb > 0 && totalRamGb < LEAST_GB - 0.5;
