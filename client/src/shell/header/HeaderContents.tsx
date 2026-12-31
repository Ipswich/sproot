import { Box, Burger, Container, Title } from "@mantine/core";
import classes from "@sproot/sproot-client/src/shell/header/HeaderContents.module.css";
import { useTransition } from "react";
import { useLocation } from "react-router-dom";
import { Page } from "../Pages";
import NotificationCenter from "./NotificationCenter";

interface HeaderContentsProps {
  navbarToggle: () => void;
  navbarOpened: boolean;
  navbarItems: Record<string, Page>;
}

export default function HeaderContents({
  navbarToggle,
  navbarOpened,
  navbarItems,
}: HeaderContentsProps) {
  const [, startTransition] = useTransition();
  const location = useLocation();
  function toggleNavbar() {
    startTransition(() => {
      navbarToggle();
    });
  }
  const headerText = getHeaderText(location.pathname, navbarItems);

  return (
    <header className={classes["header"]}>
      <Container hiddenFrom="sm" size="md" className={classes["gridInner"]!}>
        <Burger onClick={toggleNavbar} opened={navbarOpened} size="md" />
        <div className={classes["titleSlot"]!}>
          <Title hiddenFrom="sm" order={1} className={classes["hiddenTitle"]!}>
            {headerText}
          </Title>
        </div>
        <div className={classes["actionSlot"]!}>
          <NotificationCenter />
        </div>
      </Container>
      <Container visibleFrom="sm" size="md" className={classes["gridInner"]!}>
        <Box />
        <div className={classes["titleSlot"]!}>
          <Title order={1} visibleFrom="sm">
            {headerText}
          </Title>
        </div>
        <div className={classes["actionSlot"]!}>
          <NotificationCenter />
        </div>
      </Container>
    </header>
  );
}

function getHeaderText(path: string, navbarItems: Record<string, Page>) {
  const page = extractHeaderText(Object.values(navbarItems)).find(
    ({ href }) => href === path,
  );
  if (page) {
    return page.headerText;
  }
  return path.startsWith("/journals/") ? "Journals" : "";
}

function extractHeaderText(
  pages: Page[],
): { href: string; headerText: string }[] {
  const result = [];

  for (const page of pages) {
    if (page.href && page.headerText) {
      result.push({ href: page.href, headerText: page.headerText });
    }

    if (Array.isArray(page.links)) {
      result.push(...extractHeaderText(page.links));
    }
  }

  return result;
}
