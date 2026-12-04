const ENGLISH_TOPICS = [
  "Weekly grocery list and kitchen restock",
  "Review pull request comments and clean up diffs",
  "Plan weekend trip route and pack essentials",
  "Organize project notes and archive old drafts",
  "Check electricity, water and internet bills",
  "Prepare questions for Monday standup meeting",
  "Read two chapters of the systems design book",
  "Back up photos and verify drive free space",
  "Tidy desk cables and label charger adapters",
  "Update travel checklist before booking tickets",
  "Draft short summary of stage 0 test results",
  "Sort bookmarks into reading and reference lists",
];

const VIETNAMESE_TOPICS = [
  "Mua rau muống và cà chua ở chợ sáng",
  "Gọi điện hỏi thăm ông bà cuối tuần này",
  "Nấu canh chua cá lóc và thịt kho trứng",
  "Kiểm tra lịch bảo dưỡng xe máy định kỳ",
  "Ôn lại từ vựng tiếng Anh trước khi ngủ",
  "Mang áo mưa và sạc dự phòng khi đi làm",
  "Ghi chú ý tưởng mới cho ứng dụng ghi chép",
  "Đặt lịch khám răng vào sáng thứ bảy",
  "Mua thêm cà phê phin, sữa đặc và bánh mì",
  "Sắp xếp lại tủ sách và dọn bàn học",
  "Kiểm tra gõ tiếng Việt có dấu trên điện thoại",
  "Chuẩn bị đồ ăn trưa cho ngày mai",
];

const MARKERS = ["- [ ] ", "- [x] ", "- "] as const;

/**
 * Generates a deterministic 500-line markdown checklist nested up to 5 levels
 * (2-space indents: 0, 2, 4, 6, 8 spaces), mixing unchecked, checked and plain
 * items, with about one third of the lines in Vietnamese with accents.
 */
export function generateSampleChecklist(): string {
  const lines: string[] = [];

  for (let i = 0; i < 500; i++) {
    // Cycle smoothly through nesting levels 0..4 (up to 5 levels deep)
    const cycle = i % 10;
    const level = cycle < 5 ? cycle : 9 - cycle;
    const indent = "  ".repeat(level);
    const marker = MARKERS[i % MARKERS.length];

    // Exactly 1/3 of lines (every 3rd line) are Vietnamese with accents
    const isVietnamese = i % 3 === 1;
    const text = isVietnamese
      ? VIETNAMESE_TOPICS[Math.floor(i / 3) % VIETNAMESE_TOPICS.length]
      : ENGLISH_TOPICS[i % ENGLISH_TOPICS.length];

    lines.push(`${indent}${marker}${text} (#${i + 1})`);
  }

  return lines.join("\n");
}
