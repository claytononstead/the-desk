import { createStart } from "@tanstack/react-start";

export const startInstance = createStart(() => ({
  serverFns: {
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (response.headers.get("content-type")) return response;
      const text = (await response.text()).replace(/\s+/g, " ").trim().slice(0, 160);
      throw new Error(text || `The board request failed (${response.status}). Reload.`);
    },
  },
}));
