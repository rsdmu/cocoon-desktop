import { LEAST_REPORTED_GB, type ModelReadinessStatus } from "@cocoon/shared";

/** No assistant can run on this computer, whatever is downloaded. */
export const isWeak = ({ totalRamGb, otherChip }: ModelReadinessStatus) => otherChip || (totalRamGb > 0 && totalRamGb < LEAST_REPORTED_GB);
