import course from "@/data/course.json";

type CourseProject = {
  day: number;
  title: string;
  week: number;
  world: string;
  kind: string;
  businessBrief: string;
  steps: string;
  deliverable: string;
};

export const projects = (course as CourseProject[])
  .filter((item) => item.kind === "project")
  .map((item) => ({
    id: `day-${item.day}`,
    day: item.day,
    title: item.title.replace(/^PROJECT:\s*/, ""),
    week: item.week,
    world: item.world,
    description: item.businessBrief,
    requirements: item.steps,
    deliverable: item.deliverable,
  }));

export function findProject(id: unknown) {
  return typeof id === "string" ? projects.find((project) => project.id === id) ?? null : null;
}

export function normalizeHttpsUrl(value: unknown, kind: "github" | "demo"): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return null;
    if (kind === "github") {
      if (url.hostname.toLowerCase() !== "github.com") return null;
      const match = url.pathname.match(/^\/([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
      if (!match || match[2] === "." || match[2] === "..") return null;
      url.pathname = `/${match[1]}/${match[2].replace(/\.git$/i, "")}`;
      url.search = "";
      return url.toString().replace(/\/$/, "");
    }
    url.hostname = url.hostname.toLowerCase();
    url.search = "";
    return url.toString().replace(/\/$/, "") || url.origin;
  } catch {
    return null;
  }
}
