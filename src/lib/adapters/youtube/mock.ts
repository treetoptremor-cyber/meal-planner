import { ingredientText } from "../fetcher/ingredient-text";
import type { YouTubeTransport } from "./index";

// Fixture videos written for this project.
const VIDEOS: Record<string, { title: string; channel: string; description: string }> = {
  fixtureVid1: {
    title: "Sheet Pan Sausage and Peppers",
    channel: "Fixture Kitchen",
    description:
      "Easy weeknight dinner.\n\nIngredients:\n4 sausages\n2 bell peppers\n1 onion\n\nInstructions:\nFIXTURE-STEP: Spread everything on the pan.",
  },
  fixtureVid2: {
    title: "Ten Minute Garlic Noodles",
    channel: "Fixture Kitchen",
    description: "Ingredients:\n8 oz noodles\n6 cloves garlic\n2 tbsp butter",
  },
  fixtureVid3: {
    title: "Black Bean Tacos",
    channel: "Fixture Kitchen",
    description: "Ingredients:\n1 can black beans\n8 corn tortillas\n1 avocado",
  },
};

export const mockDataApiTransport: YouTubeTransport = async (ids) =>
  ids.map((id) => {
    const video = Object.hasOwn(VIDEOS, id) ? VIDEOS[id] : null;
    if (!video) return null;
    const { text, partial } = ingredientText(video.description);
    return { id, ...video, description: text, ...(text && partial ? { partial } : {}) };
  });

export const mockOEmbedTransport: YouTubeTransport = async (ids) =>
  ids.map((id) => {
    const video = Object.hasOwn(VIDEOS, id) ? VIDEOS[id] : null;
    return video ? { id, title: video.title, channel: video.channel, description: null } : null;
  });
