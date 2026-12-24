export function convertToNumber(input: string, fallback: number | null): number {
    let parsed: number = parseFloat(input);

    if (!parsed || Number.isFinite(parsed)) {
        return fallback ?? 0;
    }

    return parsed;
}