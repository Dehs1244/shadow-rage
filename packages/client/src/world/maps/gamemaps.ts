import type { Group } from 'three';
import type { Vec3 } from '@shadow-rage/shared';

export interface MinimapData {
    image: HTMLImageElement;
    x0: number;
    y0: number;
    metresPerPixel: number;
}

export interface GameMap {
    readonly minimap?: MinimapData;
    readonly group: Group;
    readonly chunks?: { loaded: number; pending: number; total: number };

    ground(x: number, y: number, z: number): number | undefined;
    updateAsync?(x: number, y: number): Promise<void>;
    dispose?(): void;
}

export interface MapDefinition {
    readonly id: string;
    readonly title: string;
    readonly note?: string;
    readonly destinations?: Record<string, Vec3>;

    create(): GameMap;
}

export interface Tile {
    key: string;
    x: number;
    y: number;
    count: number
}

export interface Layer {
    kind: 'detail' | 'foliage' | 'background';
    radius: number;
    name: string;
    side: number;
    cell: number;
    pad: number;
    size: number;
    tiles: Tile[]
}

export interface Chunk extends Tile {
    layer: Layer;
    id: string;
    distance: number
}

export interface MapManifest {
    version: 1;
    revision: string;
    title: string;
    note: string;
    origin: Vec3;
    size: number;
    destinations: Record<string, Vec3>;
    layers: Layer[];
}

export async function readManifest(base: string): Promise<MapManifest | undefined> {
    // Dehs: [TODO] into api client.
    const response = await fetch(base + 'manifest.json',
        {
            cache: 'no-store'
        });

    if (response.status === 404)
        return undefined;

    if (!response.ok)
        throw Error('Map manifest HTTP ' + response.status);

    const manifest: MapManifest = await response.json();
    if (manifest.version !== 1 || !manifest.layers?.length)
        throw Error('Unsupported map manifest');

    return manifest;
}