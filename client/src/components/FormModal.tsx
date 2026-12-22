import { Modal, type ModalProps, ScrollArea } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";

/**
 * A dialog that fills the screen on a phone. Its content is only mounted while it is open, so a form in it starts
 * fresh each time.
 */
export default function FormModal(props: ModalProps) {
  const isMobile = useMediaQuery("(max-width: 48em)");

  return (
    <Modal
      overlayProps={{ backgroundOpacity: 0.55, blur: 3 }}
      fullScreen={isMobile}
      scrollAreaComponent={ScrollArea.Autosize}
      centered
      size="lg"
      padding={isMobile ? "md" : "lg"}
      {...props}
    />
  );
}
