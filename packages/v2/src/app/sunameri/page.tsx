import type { Metadata } from "next";

import { SculptStudy } from "@/features/mist-portfolio/ui/sculpt-study";

export const metadata: Metadata = {
  title: "Sunameri — sculpt study",
  robots: { index: false, follow: false },
};

const Page = () => {
  return <SculptStudy />;
};

export default Page;
