import "dotenv/config";
import { Retrieve } from "../services/retrieval";
import { readFile, editFile } from "./filetool";

export async function searchCode(query: string,repositoryId: number){
    return await Retrieve( query,repositoryId);
}

export {
    readFile,
    editFile
};