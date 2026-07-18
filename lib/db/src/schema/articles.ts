import { pgTable, serial, text, json, timestamp } from "drizzle-orm/pg-core";

export interface ArticleSection {
  question: string;
  answer: string;
}

export const articles = pgTable("articles", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  metaDescription: text("meta_description").notNull(),
  publishDate: text("publish_date").notNull(),
  updatedDate: text("updated_date"),
  excerpt: text("excerpt").notNull(),
  sections: json("sections").notNull().$type<ArticleSection[]>(),
  relatedSlugs: json("related_slugs").$type<string[]>().default([]),
  status: text("status").notNull().default("published"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type Article = typeof articles.$inferSelect;
export type NewArticle = typeof articles.$inferInsert;
