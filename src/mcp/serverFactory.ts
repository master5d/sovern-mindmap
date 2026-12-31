import { CanvasSession } from './canvasSession.js';
import { canvasTool, runCanvasTool } from './canvasTool.js';
import { Server } from "@modelcontextprotocol/server";
import type { CallToolResult, Tool } from "@modelcontextprotocol/server";
import { appendArtifact, readDecisions } from "./artifactInbox.js";
import { recordVibe, summaryOf } from "./vibeCheck.js";
import {
  CanvasFileStore,
  createCanvasNode,
  updateCanvasNode,
  readCanvasBranch,
  calculateCanvasRollup,
  SOVERN_LAYERS,
  SOVERN_STATUSES,
} from "./canvasFileStore.js";

const TOOLS: Tool[] = [
  {
    name: "read_graph",
    description: "Get the full SOVRN mindmap in JSON Canvas format",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "read_branch",
    description: "Get a specific subtree of the graph",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string", description: "Root node ID of the branch" },
      },
      required: ["node_id"],
    },
  },
  {
    name: "create_node",
    description: "Add a new node to the mindmap",
    inputSchema: {
      type: "object",
      properties: {
        parent_id: { type: "string", description: "Parent node ID (optional)" },
        label: { type: "string", description: "Title of the node" },
        layer: { type: "string", enum: [...SOVERN_LAYERS], description: "SOVRN layer — exactly one of the enum values (English), even if the user writes in another language" },
        status: { type: "string", enum: [...SOVERN_STATUSES], description: "Initial status (default idle)" },
        budget: { type: "number", description: "Optional budget value" },
      },
      required: ["label", "layer"],
    },
  },
  {
    name: "update_node",
    description: "Update metadata of an existing node",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string" },
        patch: {
          type: "object",
          properties: {
            label: { type: "string" },
            status: { type: "string", enum: [...SOVERN_STATUSES] },
            budget: { type: "number" },
            agent: { type: "string" },
          }
        }
      },
      required: ["node_id", "patch"],
    },
  },
  {
    name: "calculate_budget_rollup",
    description: "Calculate total budget for a specific branch",
    inputSchema: {
      type: "object",
      properties: {
        node_id: { type: "string" },
      },
      required: ["node_id"],
    },
  },
  {
    name: "create_artifact_node",
    description: "Creates an interactive UI Artifact node containing React code",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Raw React component code (must define an 'App' component)" },
        name: { type: "string", description: "Optional human-readable name for the artifact" },
        variant_group: { type: "string", description: "Optional group id to cluster A/B variants" },
        project_dir: { type: "string", description: "Optional target project directory for export" },
      },
      required: ["code"],
    },
  },
  {
    name: "read_artifact_decisions",
    description: "Read human approve/reject decisions recorded for canvas artifacts",
    inputSchema: {
      type: "object",
      properties: {
        variant_group: { type: "string", description: "Optional filter to a specific variant group" },
      },
    },
  },
  {
    name: "vibe_check_artifact",
    description: "Vibe-check a canvas artifact: embed its screenshot and compare it with a moodboard center. Returns inside|edge|outside with the distance and the cluster radius_p90, and shows it as a badge next to Approve/Reject. An instrument, not a judge: it never records a decision.",
    inputSchema: {
      type: "object",
      properties: {
        artifact_id: { type: "string", description: "Artifact id (the artifactId of the canvas node)" },
        file: { type: "string", description: "Absolute path of a .png/.jpg/.webp screenshot of the artifact, under the configured workspace" },
        ref: { type: "string", description: "Moodboard center: c<id> from clusters.json, or sel-<id> from a selection centroid" },
      },
      required: ["artifact_id", "file", "ref"],
    },
  },
  canvasTool,
];

async function callTool(
  store: CanvasFileStore,
  session: CanvasSession,
  name: string,
  args: Record<string, unknown> | undefined,
): Promise<CallToolResult> {
  try {
    switch (name) {
      case "canvas":
        return { content: [{ type: "text", text: JSON.stringify(runCanvasTool(session, args ?? {})) }] };
      case "read_graph":
        return {
          content: [{ type: "text", text: JSON.stringify(store.read(), null, 2) }],
        };

      case "read_branch": {
        const branch = readCanvasBranch(store.read(), args?.node_id as string);
        return {
          content: [{ type: "text", text: JSON.stringify(branch, null, 2) }],
        };
      }

      case "create_node": {
        const node = store.mutate((canvas) =>
          createCanvasNode(canvas, {
            label: args?.label as string,
            layer: args?.layer as string,
            parentId: args?.parent_id as string | undefined,
            status: args?.status as string | undefined,
            budget: args?.budget as number | undefined,
          })
        );
        return {
          content: [{ type: "text", text: `Node created with ID: ${node.id}` }],
        };
      }

      case "update_node": {
        store.mutate((canvas) =>
          updateCanvasNode(canvas, args?.node_id as string, args?.patch as any)
        );
        return {
          content: [{ type: "text", text: `Node ${args?.node_id} updated successfully.` }],
        };
      }

      case "calculate_budget_rollup": {
        const total = calculateCanvasRollup(store.read(), args?.node_id as string);
        return {
          content: [{ type: "text", text: `Total rollup budget for ${args?.node_id}: $${total}` }],
        };
      }

      case "create_artifact_node": {
        const e = appendArtifact({
          code: args?.code as string,
          name: args?.name as string | undefined,
          variant_group: args?.variant_group as string | undefined,
          project_dir: args?.project_dir as string | undefined,
        });
        return {
          content: [{ type: "text", text: `Artifact ${e.id} queued to canvas inbox` + (e.variant_group ? ` (group ${e.variant_group})` : '') }],
        };
      }

      case "read_artifact_decisions": {
        const variantGroup = args?.variant_group as string | undefined;
        const decisions = readDecisions().filter(d => !variantGroup || d.variant_group === variantGroup);
        return {
          content: [{ type: "text", text: JSON.stringify(decisions) }],
        };
      }

      case "vibe_check_artifact": {
        const v = await recordVibe({ artifactId: args?.artifact_id, file: args?.file, ref: args?.ref });
        return {
          content: [{ type: "text", text: JSON.stringify(summaryOf(v)) }],
        };
      }

      default:
        throw new Error(`Tool not found: ${name}`);
    }
  } catch (error: any) {
    return {
      isError: true,
      content: [{ type: "text", text: error.message }],
    };
  }
}

export function buildServer(store: CanvasFileStore, boards: string[] = [store.path]): Server {
  const session = new CanvasSession(boards);
  const server = new Server(
    {
      name: "sovern-mindmap-server",
      version: "1.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.setRequestHandler("tools/list", async () => ({ tools: TOOLS }));
  server.setRequestHandler("tools/call", async (request) =>
    callTool(store, session, request.params.name, request.params.arguments)
  );

  return server;
}
