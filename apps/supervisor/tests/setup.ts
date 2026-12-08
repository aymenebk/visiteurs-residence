// findBy*/waitFor wait longer: the suites run in parallel with the in-process contract mock.
import { configure } from "@testing-library/react-native";

configure({ asyncUtilTimeout: 5000 });
