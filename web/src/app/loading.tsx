import { BenchLoading } from "@/components/brand/BenchLoading";
import { THEME_COOKIE } from "@/lib/theme";

// Before the first paint: the dark colours apply when the saved choice (or the device) says so, so the loading screen never flashes white.
const THEME_BOOT = `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark|system)/);var t=m?m[1]:"system";if(t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.dataset.bd="dark"}catch(e){}})();`;

// Shown while any page below the root loads, including the switch between the user area and the staff page.
export default function Loading() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <BenchLoading variant="screen" />
    </>
  );
}
