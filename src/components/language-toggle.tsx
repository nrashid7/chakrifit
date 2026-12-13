import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n";
import { cn } from "@/lib/utils";

export function LanguageToggle({ dark = false }: { dark?: boolean }) {
  const { language, toggleLanguage, t } = useLanguage();
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggleLanguage}
      className={cn(
        "shrink-0 px-2 text-xs sm:px-3 sm:text-sm",
        dark && "text-white/80 hover:bg-white/10 hover:text-white",
      )}
      aria-label={language === "en" ? "Switch to Bangla" : "Switch to English"}
    >
      {language === "en" ? t("lang.switchToBn") : t("lang.switchToEn")}
    </Button>
  );
}
