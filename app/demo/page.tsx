import type { Metadata } from "next";
import SampleDemo from "./SampleDemo";

const title = "Sample map · Semantic Audio Map";
const description =
  "Explore a mind map made from two voice memos. No invite code needed.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description },
};

export default function DemoPage() {
  return <SampleDemo />;
}
