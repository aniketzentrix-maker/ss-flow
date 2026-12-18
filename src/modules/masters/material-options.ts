import { listAllGrades, listAllFinishes } from "./grades-finishes";

export async function materialOptions(plantIds: string[]) {
  const [grades, finishes] = await Promise.all([
    listAllGrades({ plantIds, activeOnly: true }),
    listAllFinishes({ plantIds, activeOnly: true }),
  ]);
  return {
    grades: grades.map(row => row.name),
    finishes: finishes.map(row => row.name),
  };
}
