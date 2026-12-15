import { RecipePage, type RecipePageProps } from "../recipe-page";

export default function CookPage(props:RecipePageProps) {
  return <RecipePage {...props} immersive />;
}
