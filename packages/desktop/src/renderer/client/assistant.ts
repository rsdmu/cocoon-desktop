import { LEAST_REPORTED_GB, type ModelReadinessStatus } from "@cocoon/shared";

export const isWeak = ({ totalRamGb }: Pick<ModelReadinessStatus, "totalRamGb">) => totalRamGb > 0 && totalRamGb < LEAST_REPORTED_GB;
