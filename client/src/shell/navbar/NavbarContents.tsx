import { Code, Group, ScrollArea } from "@mantine/core";
import { LinksGroup } from "./NavbarLinksGroup";
import classes from "./css/NavbarContents.module.css";
import { Page } from "../Pages";
import { useState } from "react";
import ColorToggle from "../../ColorToggle";
import AccountMenu from "./AccountMenu";

interface NavbarContentsProps {
  closeNavbar: () => void;
  pages: Page[];
}

export default function NavbarContents({
  closeNavbar: closeNavbar,
  pages,
}: NavbarContentsProps) {
  const [openedLinkGroups, setOpenedLinkGroups] = useState([] as string[]);
  const links = pages.map((item: Page) => (
    <LinksGroup
      page={item}
      navLinkText={item.navLinkText}
      icon={item.icon}
      closeNavbar={closeNavbar}
      key={item.navLinkText}
      openedLinkGroups={openedLinkGroups}
      setOpenedLinkGroups={setOpenedLinkGroups}
    />
  ));

  return (
    <nav className={classes["navbar"]!}>
      <div className={classes["header"]}>
        <Group justify="space-between">
          <h1>Sproot</h1>
        </Group>
      </div>

      <ScrollArea className={classes["links"]!}>
        <div className={classes["linksInner"]}>{links}</div>
      </ScrollArea>

      <div className={classes["footer"]}>
        <Group justify="space-between" align="center" wrap="nowrap">
          <Group gap="xs">
            <ColorToggle />
            <AccountMenu />
          </Group>
          <Code fw={700}>{import.meta.env["VITE_VERSION"]}</Code>
        </Group>
      </div>
    </nav>
  );
}
