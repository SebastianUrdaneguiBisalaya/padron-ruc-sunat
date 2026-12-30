import { Home } from "@/features/home/home";
import { ThemeSwitch } from "@/features/theme/theme-switch";

export default function Page() {
  return (
    <>
      <header className="fixed top-4 right-4">
        <ThemeSwitch />
      </header>
      <Home />
    </>
  );
}
