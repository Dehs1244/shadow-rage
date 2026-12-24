export namespace ShadowRagePaths {
    export function normalize(p: string): string {
        const out: string[] = [];
        
        for (const seg of p.replace(/\\/g, '/').split('/')) {
            if (!seg || seg === '.') continue;
            if (seg === '..') out.pop();
            else out.push(seg);
        }

        return out.join('/');
    }
}