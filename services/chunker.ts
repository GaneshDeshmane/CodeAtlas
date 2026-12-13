import{RecursiveCharacterTextSplitter } from "@langchain/textsplitters"
export async function chuncking(content : string){
    const splitter = new RecursiveCharacterTextSplitter({
        chunkSize:1000,
        chunkOverlap:200
    })
    const splitterdata=await splitter.splitText(content)
    return splitterdata
}