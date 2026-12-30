import { GoLight, Python, TypeScript } from "@ridemountainpig/svgl-react";
import type { ReactNode } from "react";

import type { DiagramLabels } from "./content";

/** Position and size, in pixels: left, top, width, height. */
type Box = readonly [number, number, number, number];
/** A line between two points and the second at which its pulse starts. */
type Wire = readonly [x1: number, y1: number, x2: number, y2: number, at: number];

const PARSERS = [0, 1, 2, 3] as const;

const wideWires: readonly Wire[] = [
  [200, 150, 304, 150, 0],
  ...PARSERS.map((n): Wire => [440, 150, 544, 42 + n * 72, 0.7]),
  ...PARSERS.map((n): Wire => [664, 42 + n * 72, 768, 150, 1.4]),
  [904, 150, 968, 150, 2.1],
  ...PARSERS.map((n): Wire => [200, 362 + n * 72, 440, 470, 3.7]),
  [680, 470, 968, 470, 4.4],
];

const tallWires: readonly Wire[] = [
  [170, 88, 170, 124, 0],
  ...PARSERS.map((n): Wire => [170, 180, 38 + n * 88, 228, 0.7]),
  ...PARSERS.map((n): Wire => [38 + n * 88, 268, 170, 316, 1.4]),
  [170, 372, 170, 408, 2.1],
  [170, 464, 170, 520, 2.8],
  ...PARSERS.map((n): Wire => [38 + n * 88, 716, 170, 668, 3.7]),
  [170, 612, 170, 576, 4.4],
];

const across = ([x1, y1, x2, y2]: Wire) => `M${x1} ${y1}H${(x1 + x2) / 2}V${y2}H${x2}`;
const down = ([x1, y1, x2, y2]: Wire) => `M${x1} ${y1}V${(y1 + y2) / 2}H${x2}V${y2}`;

interface WiresProps {
  size: readonly [number, number];
  lines: readonly { d: string; at: number }[];
}

function Wires({ size: [width, height], lines }: WiresProps) {
  return (
    <svg width={width} height={height} fill="none" className="absolute inset-0">
      {lines.map(({ d }) => (
        <path key={d} d={d} strokeWidth="2" className="stroke-step-2" />
      ))}
      {lines.map(({ d, at }) => (
        <path key={d} d={d} data-pulse={at} strokeWidth="10" className="stroke-ink opacity-0" />
      ))}
    </svg>
  );
}

interface NodeProps {
  box: Box;
  className: string;
  children: ReactNode;
}

function Node({ box: [left, top, width, height], className, children }: NodeProps) {
  return (
    <div style={{ left, top, width, height }} className={`absolute flex items-center ${className}`}>
      {children}
    </div>
  );
}

function Pair({ text: [name, detail] }: { text: readonly [string, string] }) {
  return (
    <span>
      {name}
      <br />
      <span className="text-[13px] text-current/75">{detail}</span>
    </span>
  );
}

export function WideDiagram({ labels }: { labels: DiagramLabels }) {
  const node = "bg-tint px-4";
  const client = `${node} gap-3`;
  return (
    <div data-diagram="wide" className="relative h-[620px] w-[1120px]">
      <Wires
        size={[1120, 620]}
        lines={[
          ...wideWires.map((wire) => ({ d: across(wire), at: wire[4] })),
          { d: "M1044 186V434", at: 2.8 },
        ]}
      />
      <Node box={[0, 114, 200, 72]} className={node}>
        <Pair text={labels.file} />
      </Node>
      <Node box={[304, 114, 136, 72]} className={node}>
        <Pair text={labels.reader} />
      </Node>
      {PARSERS.map((n) => (
        <Node key={n} box={[544, 20 + n * 72, 120, 44]} className={node}>
          {labels.parser}
        </Node>
      ))}
      <Node box={[768, 114, 136, 72]} className={node}>
        <Pair text={labels.writer} />
      </Node>
      <Node box={[968, 114, 152, 72]} className={node}>
        <Pair text={labels.newFile} />
      </Node>
      <Node box={[0, 340, 200, 44]} className={client}>
        <TypeScript className="size-5" />
        TypeScript
      </Node>
      <Node box={[0, 412, 200, 44]} className={client}>
        <Python className="size-5" />
        Python
      </Node>
      <Node box={[0, 484, 200, 44]} className={client}>
        <GoLight className="h-4 w-auto" />
        Go
      </Node>
      <Node box={[0, 556, 200, 44]} className={node}>
        {labels.mcp}
      </Node>
      <Node box={[440, 434, 240, 72]} className={node}>
        <Pair text={labels.api} />
      </Node>
      <Node box={[968, 434, 152, 72]} className="bg-ink px-4 text-white">
        <Pair text={labels.liveFile} />
      </Node>
      <Node box={[0, 76, 200, 22]} className="font-semibold">
        {labels.daily}
      </Node>
      <Node box={[0, 300, 200, 22]} className="font-semibold">
        {labels.request}
      </Node>
      <Node box={[826, 300, 200, 22]} className="justify-end font-semibold">
        {labels.replaces}
      </Node>
    </div>
  );
}

export function TallDiagram({ labels }: { labels: DiagramLabels }) {
  const center = "justify-center text-center";
  const node = `${center} bg-tint`;
  const small = `${node} text-[13px]`;
  return (
    <div
      data-diagram="tall"
      className="relative mx-auto h-[800px] w-[340px] max-[383px]:[zoom:0.82]"
    >
      <Wires size={[340, 800]} lines={tallWires.map((wire) => ({ d: down(wire), at: wire[4] }))} />
      <Node box={[70, 0, 200, 22]} className={`${center} font-semibold`}>
        {labels.daily}
      </Node>
      <Node box={[70, 32, 200, 56]} className={node}>
        <Pair text={labels.file} />
      </Node>
      <Node box={[70, 124, 200, 56]} className={node}>
        <Pair text={labels.reader} />
      </Node>
      {PARSERS.map((n) => (
        <Node key={n} box={[n * 88, 228, 76, 40]} className={small}>
          {labels.parser}
        </Node>
      ))}
      <Node box={[70, 316, 200, 56]} className={node}>
        <Pair text={labels.writer} />
      </Node>
      <Node box={[70, 408, 200, 56]} className={node}>
        <Pair text={labels.newFile} />
      </Node>
      <Node box={[182, 481, 158, 22]} className="text-sm font-semibold">
        {labels.replaces}
      </Node>
      <Node box={[70, 520, 200, 56]} className={`${center} bg-ink text-white`}>
        <Pair text={labels.liveFile} />
      </Node>
      <Node box={[70, 612, 200, 56]} className={node}>
        <Pair text={labels.api} />
      </Node>
      <Node box={[0, 716, 76, 40]} className={small}>
        <TypeScript className="size-5" />
      </Node>
      <Node box={[88, 716, 76, 40]} className={small}>
        <Python className="size-5" />
      </Node>
      <Node box={[176, 716, 76, 40]} className={small}>
        <GoLight className="h-4 w-auto" />
      </Node>
      <Node box={[264, 716, 76, 40]} className={small}>
        MCP
      </Node>
      <Node box={[70, 772, 200, 22]} className={`${center} font-semibold`}>
        {labels.request}
      </Node>
    </div>
  );
}
